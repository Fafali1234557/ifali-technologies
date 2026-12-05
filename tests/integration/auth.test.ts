import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auth } from "@/server/auth/auth";
import { db } from "@/server/db";
import { TEST_PASSWORD, createUser } from "../support/factories";

const BASE = "http://localhost:3000";

/** Calls the real HTTP endpoint, exactly as a browser would, from a chosen IP. */
function post(path: string, body: unknown, opts: { ip?: string; cookie?: string } = {}) {
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "x-forwarded-for": opts.ip ?? `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
        ...(opts.cookie ? { cookie: opts.cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

function sessionCookie(res: Response): string {
  const raw = res.headers.getSetCookie().find((c) => c.includes("session_token"));
  if (!raw) throw new Error("no session cookie set");
  return raw.split(";")[0]!;
}

let user: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  user = await createUser(db);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("sign-in", () => {
  it("signs in with the right password, creates a database session and audits it", async () => {
    const res = await post("/sign-in/email", { email: user.email, password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    const cookie = sessionCookie(res);

    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.user.id).toBe(user.id);
    expect(await db.session.count({ where: { userId: user.id } })).toBeGreaterThan(0);

    const audit = await db.auditLog.findFirst({ where: { action: "auth.sign_in.succeeded", actorUserId: user.id } });
    expect(audit).not.toBeNull();
  });

  it("stores the password as a hash, never as plain text", async () => {
    const account = await db.account.findFirstOrThrow({ where: { userId: user.id, providerId: "credential" } });
    expect(account.password).toBeTruthy();
    expect(account.password).not.toContain(TEST_PASSWORD);
  });

  it("rejects a wrong password with the same answer as an unknown email, and audits both", async () => {
    const wrong = await post("/sign-in/email", { email: user.email, password: "not-the-password" });
    const unknownEmail = `nobody-${randomUUID()}@ifali-tests.test`;
    const unknown = await post("/sign-in/email", { email: unknownEmail, password: "whatever-password" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.headers.getSetCookie().some((c) => c.includes("session_token="))).toBe(false);

    const failed = await db.auditLog.findMany({ where: { action: "auth.sign_in.failed" }, orderBy: { createdAt: "desc" }, take: 20 });
    const emails = failed.map((f) => (f.metadata as { attemptedEmail?: string } | null)?.attemptedEmail);
    expect(emails).toContain(user.email);
    expect(emails).toContain(unknownEmail);
  });

  it("does not allow public sign-up", async () => {
    const res = await post("/sign-up/email", {
      email: `self-signup-${randomUUID()}@ifali-tests.test`,
      password: "a-long-enough-password",
      name: "Self Signup",
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).not.toBe(500);
  });

  it("rate-limits repeated sign-in attempts from one IP address", async () => {
    const ip = `192.0.2.${Math.floor(Math.random() * 250)}`;
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await post("/sign-in/email", { email: user.email, password: "guessing-password" }, { ip });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(5)).toContain(429);
  });

  it("locks one account after 10 wrong passwords, even from different IP addresses", async () => {
    const victim = await createUser(db);
    // Every guess comes from a new random IP, so the per-IP limit never triggers.
    for (let i = 0; i < 10; i++) {
      expect((await post("/sign-in/email", { email: victim.email, password: `guess-number-${i}` })).status).toBe(401);
    }
    const locked = await post("/sign-in/email", { email: victim.email, password: TEST_PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.headers.getSetCookie().some((c) => c.includes("session_token="))).toBe(false);
    // An email with no account locks the same way, so the lock can't reveal who has an account.
    const ghost = `ghost-${randomUUID()}@ifali-tests.test`;
    for (let i = 0; i < 10; i++) await post("/sign-in/email", { email: ghost, password: `guess-number-${i}` });
    expect((await post("/sign-in/email", { email: ghost, password: "anything-long" })).status).toBe(429);
    // Other accounts are not affected.
    const other = await createUser(db);
    expect((await post("/sign-in/email", { email: other.email, password: TEST_PASSWORD })).status).toBe(200);
  });

  it("signing out revokes the session in the database", async () => {
    const res = await post("/sign-in/email", { email: user.email, password: TEST_PASSWORD });
    const cookie = sessionCookie(res);
    const before = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(before).not.toBeNull();

    const out = await post("/sign-out", {}, { cookie });
    expect(out.status).toBe(200);

    const after = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(after).toBeNull();
    expect(await db.session.findUnique({ where: { id: before!.session.id } })).toBeNull();
    const audit = await db.auditLog.findFirst({ where: { action: "auth.sign_out", entityId: before!.session.id } });
    expect(audit).not.toBeNull();
  });

  it("rejects requests from another website (CSRF origin check)", async () => {
    const res = await auth.handler(
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example", cookie: "x=1" },
        body: JSON.stringify({ email: user.email, password: TEST_PASSWORD }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("does not let the browser set which school the session uses", async () => {
    const res = await post("/sign-in/email", { email: user.email, password: TEST_PASSWORD });
    const cookie = sessionCookie(res);
    const upd = await post("/update-session", { activeMembershipId: randomUUID() }, { cookie });
    expect(upd.status).not.toBe(200);
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    expect(session?.session.activeMembershipId ?? null).toBeNull();
  });
});

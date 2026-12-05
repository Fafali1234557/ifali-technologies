import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auth } from "@/server/auth/auth";
import { db } from "@/server/db";
import { ConsoleEmailSender, setEmailSenderForTests } from "@/server/email/email";
import { TEST_PASSWORD, createUser } from "../support/factories";

const BASE = "http://localhost:3000";
const sender = new ConsoleEmailSender();

function post(path: string, body: unknown) {
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

let user: Awaited<ReturnType<typeof createUser>>;

beforeAll(async () => {
  setEmailSenderForTests(sender);
  user = await createUser(db);
});
afterAll(async () => {
  setEmailSenderForTests(undefined);
  await db.$disconnect();
});

describe("password reset", () => {
  it("sends at most 3 reset emails per hour to one person, with the same answer each time", async () => {
    const target = await createUser(db);
    const answers: number[] = [];
    for (let i = 0; i < 5; i++) answers.push((await post("/request-password-reset", { email: target.email, redirectTo: "/reset-password" })).status);
    expect(answers.every((s) => s === 200)).toBe(true);
    expect(sender.outbox.filter((m) => m.to === target.email)).toHaveLength(3);
    expect(await db.auditLog.count({ where: { action: "auth.password.reset_throttled", actorUserId: target.id } })).toBe(2);
  });

  it("gives the same answer whether or not the email has an account", async () => {
    const before = sender.outbox.length;
    const unknown = await post("/request-password-reset", { email: "nobody-here@ifali-tests.test", redirectTo: "/reset-password" });
    expect(unknown.status).toBe(200);
    expect(sender.outbox.length).toBe(before);
    const known = await post("/request-password-reset", { email: user.email, redirectTo: "/reset-password" });
    expect(known.status).toBe(200);
    expect(await known.text()).toBe(await unknown.text());
    expect(sender.outbox.length).toBe(before + 1);
  });

  it("emails a link; using it changes the password, signs out everywhere and audits", async () => {
    const signIn = await post("/sign-in/email", { email: user.email, password: TEST_PASSWORD });
    expect(signIn.status).toBe(200);
    expect(await db.session.count({ where: { userId: user.id } })).toBeGreaterThan(0);

    await post("/request-password-reset", { email: user.email, redirectTo: "/reset-password" });
    const email = sender.outbox.filter((m) => m.to === user.email).at(-1);
    expect(email?.subject).toBe("Reset your IFALI SMS password");
    const token = /reset-password\/([A-Za-z0-9_-]+)/.exec(email!.text)?.[1];
    expect(token).toBeTruthy();

    const newPassword = "a brand new long password";
    const reset = await post("/reset-password", { token, newPassword });
    expect(reset.status).toBe(200);

    expect(await db.session.count({ where: { userId: user.id } })).toBe(0);
    expect((await post("/sign-in/email", { email: user.email, password: TEST_PASSWORD })).status).not.toBe(200);
    expect((await post("/sign-in/email", { email: user.email, password: newPassword })).status).toBe(200);

    expect(await db.auditLog.findFirst({ where: { action: "auth.password.reset_requested", actorUserId: user.id } })).not.toBeNull();
    expect(await db.auditLog.findFirst({ where: { action: "auth.password.reset", actorUserId: user.id } })).not.toBeNull();

    // The link works only once.
    expect((await post("/reset-password", { token, newPassword: "yet another long password" })).status).not.toBe(200);
  });
});

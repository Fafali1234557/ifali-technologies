import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ConsoleEmailSender, type EmailSender } from "@/server/email/email";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import {
  acceptInvitationAsExistingUser,
  acceptInvitationAsNewUser,
  createInvitation,
  hashToken,
  listOpenInvitations,
  lookupInvitation,
  resendInvitation,
  revokeInvitation,
} from "@/server/services/invitations";
import { resolveTenant } from "@/server/tenant/resolve";
import { contextFor, createMembership, createSchoolWithStaff, createUser } from "../support/factories";

let A: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let B: Awaited<ReturnType<typeof createSchoolWithStaff>>;
let sender: ConsoleEmailSender;
const BASE = "http://localhost:3000";
const deps = () => ({ db, sender, baseUrl: BASE });
const freshEmail = () => `invitee-${crypto.randomUUID().slice(0, 8)}@ifali-tests.test`;
const form = { name: "Ama Mensah", password: "a long safe password", confirmPassword: "a long safe password" };

/** The token from the most recent email's link. */
function lastToken(): string {
  const text = sender.outbox.at(-1)?.text ?? "";
  const match = /accept-invite\?token=([A-Za-z0-9_-]{43})/.exec(text);
  if (!match) throw new Error("no invitation link in the last email");
  return match[1];
}

async function invite(email: string, role: "TEACHER" | "PARENT" | "ACCOUNTANT" | "SCHOOL_ADMIN" = "TEACHER", school = A) {
  const r = await createInvitation(deps(), contextFor(school, "SCHOOL_ADMIN"), { email, role });
  if (!r.ok) throw new Error(r.error);
  return lastToken();
}

beforeAll(async () => {
  A = await createSchoolWithStaff(db);
  B = await createSchoolWithStaff(db);
});
beforeEach(() => {
  sender = new ConsoleEmailSender();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("creating invitations", () => {
  it("emails a one-time link, stores only its hash, and audits", async () => {
    const email = freshEmail();
    const token = await invite(email);
    expect(sender.outbox).toHaveLength(1);
    expect(sender.outbox[0].to).toBe(email);
    expect(sender.outbox[0].subject).toContain(A.school.name);

    const row = await db.invitation.findFirstOrThrow({ where: { schoolId: A.school.id, email } });
    expect(row.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(await db.auditLog.findFirst({ where: { action: "user.invited", entityId: row.id } })).not.toBeNull();
  });

  it("refuses a second open invitation for the same person and role", async () => {
    const email = freshEmail();
    await invite(email);
    const again = await createInvitation(deps(), contextFor(A, "SCHOOL_ADMIN"), { email, role: "TEACHER" });
    expect(again).toMatchObject({ ok: false, fieldErrors: { email: "Already invited." } });
  });

  it("refuses to invite someone who already has that role", async () => {
    const r = await createInvitation(deps(), contextFor(A, "SCHOOL_ADMIN"), { email: A.members.TEACHER.user.email, role: "TEACHER" });
    expect(r.ok).toBe(false);
  });

  it.each(["TEACHER", "ACCOUNTANT", "PARENT"] as const)("refuses a %s", async (role) => {
    await expect(createInvitation(deps(), contextFor(A, role), { email: freshEmail(), role: "SCHOOL_ADMIN" })).rejects.toThrow(ForbiddenError);
    expect(sender.outbox).toHaveLength(0);
  });

  it("keeps the invitation and records the problem when the email fails", async () => {
    const failing: EmailSender = { send: async () => { throw new Error("provider down"); } };
    const email = freshEmail();
    const r = await createInvitation({ db, sender: failing, baseUrl: BASE }, contextFor(A, "SCHOOL_ADMIN"), { email, role: "PARENT" });
    expect(r).toEqual({ ok: true, data: { emailSent: false } });
    const row = await db.invitation.findFirstOrThrow({ where: { schoolId: A.school.id, email } });
    expect(await db.auditLog.findFirst({ where: { action: "email.send_failed", entityId: row.id } })).not.toBeNull();
  });
});

describe("accepting as a new person", () => {
  it("creates the account and membership, and the link then stops working", async () => {
    const email = freshEmail();
    const token = await invite(email, "ACCOUNTANT");
    expect(await lookupInvitation(db, token)).toMatchObject({ state: "valid", email, role: "ACCOUNTANT", accountExists: false });

    expect(await acceptInvitationAsNewUser(db, { token, form })).toEqual({ ok: true, data: { email } });
    const user = await db.user.findUniqueOrThrow({ where: { email }, include: { memberships: true, accounts: true } });
    expect(user.emailVerified).toBe(true);
    expect(user.memberships).toMatchObject([{ schoolId: A.school.id, role: "ACCOUNTANT", status: "ACTIVE" }]);
    expect(user.accounts[0].password).not.toContain(form.password);

    const resolved = await resolveTenant(db, { userId: user.id, requestedMembershipId: null });
    expect(resolved.kind === "ok" && resolved.context.schoolId).toBe(A.school.id);

    expect(await lookupInvitation(db, token)).toEqual({ state: "used" });
    expect((await acceptInvitationAsNewUser(db, { token, form })).ok).toBe(false);
  });

  it("lets only one of two simultaneous accepts succeed", async () => {
    const token = await invite(freshEmail());
    const results = await Promise.all([acceptInvitationAsNewUser(db, { token, form }), acceptInvitationAsNewUser(db, { token, form })]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("refuses expired, revoked, replaced and made-up links", async () => {
    const expiredToken = await invite(freshEmail());
    await db.invitation.update({ where: { tokenHash: hashToken(expiredToken) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await lookupInvitation(db, expiredToken)).toEqual({ state: "expired" });
    expect((await acceptInvitationAsNewUser(db, { token: expiredToken, form })).ok).toBe(false);

    const revokedToken = await invite(freshEmail());
    const revokedRow = await db.invitation.findUniqueOrThrow({ where: { tokenHash: hashToken(revokedToken) } });
    expect((await revokeInvitation(db, contextFor(A, "SCHOOL_ADMIN"), revokedRow.id)).ok).toBe(true);
    expect((await acceptInvitationAsNewUser(db, { token: revokedToken, form })).ok).toBe(false);

    const oldToken = await invite(freshEmail());
    const row = await db.invitation.findUniqueOrThrow({ where: { tokenHash: hashToken(oldToken) } });
    expect((await resendInvitation(deps(), contextFor(A, "SCHOOL_ADMIN"), row.id)).ok).toBe(true);
    const newToken = lastToken();
    expect(newToken).not.toBe(oldToken);
    expect(await lookupInvitation(db, oldToken)).toEqual({ state: "invalid" });
    expect((await lookupInvitation(db, newToken)).state).toBe("valid");

    expect(await lookupInvitation(db, "x".repeat(43))).toEqual({ state: "invalid" });
    expect(await lookupInvitation(db, "'; DROP TABLE invitations; --")).toEqual({ state: "invalid" });
  });
});

describe("accepting with an existing account", () => {
  it("adds the second school to the same account", async () => {
    const parent = A.members.PARENT.user;
    const token = await invite(parent.email, "PARENT", B);
    expect(await lookupInvitation(db, token)).toMatchObject({ state: "valid", accountExists: true });
    expect((await acceptInvitationAsNewUser(db, { token, form })).ok).toBe(false);

    const r = await acceptInvitationAsExistingUser(db, { token, userId: parent.id });
    expect(r.ok).toBe(true);
    const memberships = await db.schoolMembership.findMany({ where: { userId: parent.id } });
    expect(memberships.map((m) => m.schoolId).sort()).toEqual([A.school.id, B.school.id].sort());
  });

  it("refuses someone signed in with a different email", async () => {
    const token = await invite(freshEmail(), "TEACHER", B);
    const someoneElse = await createUser(db);
    const r = await acceptInvitationAsExistingUser(db, { token, userId: someoneElse.id });
    expect(r).toMatchObject({ ok: false });
    expect((await lookupInvitation(db, token)).state).toBe("valid");
  });

  it("does not let an invitation undo a suspension", async () => {
    const user = await createUser(db);
    await createMembership(db, { schoolId: B.school.id, userId: user.id, role: "TEACHER", status: "SUSPENDED" });
    // The admin can't invite a suspended member...
    expect((await createInvitation(deps(), contextFor(B, "SCHOOL_ADMIN"), { email: user.email, role: "TEACHER" })).ok).toBe(false);
    // ...and an invitation created before the suspension can't be used to come back.
    const token = await invite(freshEmail(), "TEACHER", B);
    await db.invitation.update({ where: { tokenHash: hashToken(token) }, data: { email: user.email } });
    const r = await acceptInvitationAsExistingUser(db, { token, userId: user.id });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("suspended") });
    const m = await db.schoolMembership.findFirstOrThrow({ where: { userId: user.id, schoolId: B.school.id } });
    expect(m.status).toBe("SUSPENDED");
  });
});

describe("tenant isolation for invitations", () => {
  it("School A's admin cannot see, re-send or revoke School B's invitations", async () => {
    await invite(freshEmail(), "TEACHER", B);
    const bInvite = await db.invitation.findFirstOrThrow({ where: { schoolId: B.school.id, status: "PENDING" } });

    expect((await listOpenInvitations(db, contextFor(A, "SCHOOL_ADMIN"))).some((i) => i.id === bInvite.id)).toBe(false);
    await expect(resendInvitation(deps(), contextFor(A, "SCHOOL_ADMIN"), bInvite.id)).rejects.toThrow(NotFoundError);
    await expect(revokeInvitation(db, contextFor(A, "SCHOOL_ADMIN"), bInvite.id)).rejects.toThrow(NotFoundError);

    const after = await db.invitation.findUniqueOrThrow({ where: { id: bInvite.id } });
    expect(after.status).toBe("PENDING");
    expect(after.tokenHash).toBe(bInvite.tokenHash);
  });

  it("the database refuses a raw token instead of a hash", async () => {
    await expect(
      db.invitation.create({
        data: { schoolId: A.school.id, email: freshEmail(), role: "TEACHER", tokenHash: "plain-token", expiresAt: new Date(Date.now() + 1000), invitedById: A.members.SCHOOL_ADMIN.user.id },
      }),
    ).rejects.toThrow();
  });
});

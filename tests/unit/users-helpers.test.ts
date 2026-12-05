import { describe, expect, it } from "vitest";
import { acceptInviteSchema, inviteSchema, tokenSchema } from "@/features/users/schemas";
import { safeNextPath } from "@/lib/safe-redirect";
import { escapeHtml, invitationEmail } from "@/server/email/templates";
import { hashToken, inviteUrl, newInviteToken } from "@/server/services/invitations";

describe("invite tokens", () => {
  it("are long and random, and only their hash would be stored", () => {
    const a = newInviteToken();
    const b = newInviteToken();
    expect(a.token).not.toBe(b.token);
    expect(tokenSchema.safeParse(a.token).success).toBe(true);
    expect(a.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.tokenHash).toBe(hashToken(a.token));
    expect(a.tokenHash).not.toContain(a.token);
  });

  it("build a link to the accept page", () => {
    expect(inviteUrl("http://localhost:3000/", "abc")).toBe("http://localhost:3000/accept-invite?token=abc");
  });
});

describe("invitation input", () => {
  it("normalises email and only allows school roles", () => {
    expect(inviteSchema.parse({ email: " Ama@School.EDU.gh ", role: "TEACHER" })).toEqual({ email: "ama@school.edu.gh", role: "TEACHER" });
    expect(inviteSchema.safeParse({ email: "x@y.gh", role: "PLATFORM_ADMIN" }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: "not-an-email", role: "TEACHER" }).success).toBe(false);
  });

  it("requires matching passwords of a safe length", () => {
    expect(acceptInviteSchema.safeParse({ name: "Ama Mensah", password: "long enough pw", confirmPassword: "long enough pw" }).success).toBe(true);
    expect(acceptInviteSchema.safeParse({ name: "Ama Mensah", password: "short", confirmPassword: "short" }).success).toBe(false);
    const mismatch = acceptInviteSchema.safeParse({ name: "Ama Mensah", password: "long enough pw", confirmPassword: "different pw!!" });
    expect(mismatch.error?.issues[0].path).toEqual(["confirmPassword"]);
  });
});

describe("emails", () => {
  it("escape names so they cannot inject HTML", () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe("&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;");
    const email = invitationEmail({
      to: "a@b.gh",
      schoolName: "<img src=x onerror=alert(1)>",
      roleLabel: "teacher",
      inviterName: "Kofi",
      url: "http://localhost:3000/accept-invite?token=abc",
      expiresInDays: 7,
    });
    expect(email.html).not.toContain("<img src=x");
    expect(email.text).toContain("http://localhost:3000/accept-invite?token=abc");
  });
});

describe("sign-in redirect", () => {
  it("only allows addresses inside this app", () => {
    expect(safeNextPath("/accept-invite?token=abc")).toBe("/accept-invite?token=abc");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/a b", undefined, 42]) {
      expect(safeNextPath(bad), String(bad)).toBe("/dashboard");
    }
  });
});

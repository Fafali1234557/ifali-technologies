import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { getServerEnv } from "@/lib/env";
import { writeAuditSafely } from "@/server/audit/audit";
import { db } from "@/server/db";
import { getEmailSender } from "@/server/email/email";
import { passwordResetEmail } from "@/server/email/templates";
import { isSignInLocked, LOCKED_REASON, SIGN_IN_LOCK, tooManyResetEmails } from "./throttle";

const env = getServerEnv();

/** Best-effort client IP for audit entries. Behind a hosting proxy this comes from x-forwarded-for. */
function clientIp(headers: Headers | undefined): string | null {
  const forwarded = headers?.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || null;
  return headers?.get("x-real-ip") ?? null;
}

/**
 * Better Auth configuration: answers "who is this person?".
 * Which school they may access, and what they may do there, is decided by our own
 * code in src/server/tenant and src/server/permissions (see docs/adr/0002-authentication.md).
 */
export const auth = betterAuth({
  appName: "IFALI SMS",
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  database: prismaAdapter(db, { provider: "postgresql" }),

  emailAndPassword: {
    enabled: true,
    // Accounts are created by IFALI (school admins) or by invitation (everyone else),
    // never by open public sign-up. See decision D3 in docs/00-audit-and-architecture-proposal.md.
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,

    // Password reset: a one-time link, valid for 1 hour, sent by email.
    resetPasswordTokenExpiresIn: 60 * 60,
    // After a reset, every existing session is signed out (in case someone else had access).
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      // Never let a failure here reach the browser: the response must look the same
      // whether or not the email exists, so it cannot be used to discover accounts.
      try {
        // Stops someone flooding a person's inbox with reset emails from many IP addresses.
        if (await tooManyResetEmails(db, user.id)) {
          await writeAuditSafely(db, { action: "auth.password.reset_throttled", actorUserId: user.id, entityType: "User", entityId: user.id });
          return;
        }
        await getEmailSender().send(passwordResetEmail({ to: user.email, name: user.name, url }));
        await writeAuditSafely(db, { action: "auth.password.reset_requested", actorUserId: user.id, entityType: "User", entityId: user.id });
      } catch (error) {
        console.error("[email] password reset email failed", error);
        await writeAuditSafely(db, { action: "email.send_failed", actorUserId: user.id, entityType: "User", entityId: user.id, metadata: { kind: "password_reset" } });
      }
    },
    onPasswordReset: async ({ user }) => {
      await writeAuditSafely(db, { action: "auth.password.reset", actorUserId: user.id, entityType: "User", entityId: user.id });
    },
  },

  session: {
    // Sessions live in the database, so they can be revoked instantly.
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // extend at most once a day while in use
    additionalFields: {
      activeMembershipId: {
        type: "string",
        required: false,
        input: false, // the browser can never set this directly
      },
    },
  },

  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      // At most 5 sign-in attempts per minute from one IP address.
      "/sign-in/email": { window: 60, max: 5 },
      // Reset emails: at most 3 requests per minute from one IP address.
      "/request-password-reset": { window: 60, max: 3 },
      "/reset-password": { window: 60, max: 5 },
    },
  },

  // Endpoints we don't use yet are switched off to keep the attack surface small.
  disabledPaths: ["/update-user", "/change-email", "/delete-user"],

  advanced: {
    // Let the database generate UUID v7 ids (see schema.prisma).
    database: { generateId: false },
    useSecureCookies: env.NODE_ENV === "production",
    // Better Auth switches these protections OFF automatically when NODE_ENV=test.
    // We force them ON everywhere so our tests check exactly what production runs.
    disableOriginCheck: false,
    disableCSRFCheck: false,
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        // Per-account lock, on top of the per-IP limit above (see ./throttle.ts).
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email === "string" && (await isSignInLocked(db, email))) {
          throw new APIError("TOO_MANY_REQUESTS", {
            message: `Too many sign-in attempts for this account. Wait ${SIGN_IN_LOCK.minutes} minutes, or reset your password.`,
            code: LOCKED_REASON,
          });
        }
        return;
      }
      if (ctx.path !== "/sign-out") return;
      // Record sign-out while the session still exists.
      const current = await getSessionFromCtx(ctx);
      if (!current) return;
      const headers = ctx.request?.headers ?? ctx.headers;
      await writeAuditSafely(db, {
        action: "auth.sign_out",
        actorUserId: current.user.id,
        entityType: "Session",
        entityId: current.session.id,
        ipAddress: clientIp(headers),
        userAgent: headers?.get("user-agent") ?? null,
      });
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email") return;
      const headers = ctx.request?.headers ?? ctx.headers;
      const ipAddress = clientIp(headers);
      const userAgent = headers?.get("user-agent") ?? null;
      const returned = ctx.context.returned;

      if (returned instanceof APIError) {
        const body = (ctx.body ?? {}) as { email?: unknown };
        await writeAuditSafely(db, {
          action: "auth.sign_in.failed",
          metadata: {
            // The attempted email helps investigate password-guessing attacks.
            attemptedEmail:
              typeof body.email === "string" ? body.email.toLowerCase().slice(0, 254) : null,
            reason: returned.body?.code === LOCKED_REASON ? LOCKED_REASON : returned.status,
          },
          ipAddress,
          userAgent,
        });
        return;
      }

      const newSession = ctx.context.newSession;
      if (newSession) {
        await writeAuditSafely(db, {
          action: "auth.sign_in.succeeded",
          actorUserId: newSession.user.id,
          entityType: "Session",
          entityId: newSession.session.id,
          ipAddress,
          userAgent,
        });
      }
    }),
  },

  // Lets server actions set the session cookie. Must be the last plugin.
  plugins: [nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;

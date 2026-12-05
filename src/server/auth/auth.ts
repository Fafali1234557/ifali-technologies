import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { getServerEnv } from "@/lib/env";
import { writeAuditSafely } from "@/server/audit/audit";
import { db } from "@/server/db";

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
            reason: returned.status,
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

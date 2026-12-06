/**
 * Makes someone an IFALI platform admin (or removes it). This is the ONLY way to do it: the app
 * itself has no button for it, so a hacked school account can never make itself IFALI staff.
 *
 *   npm run platform:admin -- --email you@ifali.example --name "Your Name"
 *   npm run platform:admin -- --email you@ifali.example --revoke
 *
 * If no account exists for the email yet, --name creates one with a random password that nobody
 * knows. The person then opens the sign-in page and uses "Forgot your password?" to choose their
 * own (that also proves they own the email address).
 *
 * Uses DATABASE_URL from .env (or from the environment, e.g. for production). It prints which
 * database server it is changing before it does anything.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "../src/generated/prisma/client";

function fail(message: string): never {
  console.error(`\n[platform-admin] ${message}\n`);
  process.exit(1);
}

const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string" }, revoke: { type: "boolean", default: false } },
});

const email = values.email?.trim().toLowerCase() ?? fail('Give the email address: --email "person@example.com"');
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(`"${email}" is not an email address.`);
const name = values.name?.trim();

const databaseUrl = process.env.DATABASE_URL ?? fail("DATABASE_URL is not set.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

async function main() {
  console.log(`[platform-admin] Database server: ${new URL(databaseUrl).hostname}`);
  let user = await db.user.findUnique({ where: { email }, select: { id: true, name: true, platformRole: true } });

  if (values.revoke) {
    if (!user || user.platformRole !== "PLATFORM_ADMIN") return console.log(`[platform-admin] ${email} is not a platform admin. Nothing to do.`);
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { platformRole: null } }),
      db.auditLog.create({ data: { action: "platform.admin.revoked", entityType: "User", entityId: user.id, metadata: { via: "command line" } } }),
    ]);
    return console.log(`[platform-admin] ${email} is no longer a platform admin (takes effect immediately).`);
  }

  let created = false;
  if (!user) {
    if (!name || name.length < 2) fail(`No account uses ${email} yet. Add --name "Their Full Name" to create one.`);
    // A long random password nobody knows; the person sets their own with "Forgot your password?".
    const passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
    user = await db.$transaction(async (tx) => {
      const u = await tx.user.create({ data: { name, email }, select: { id: true, name: true, platformRole: true } });
      await tx.account.create({ data: { userId: u.id, providerId: "credential", accountId: u.id, password: passwordHash } });
      return u;
    });
    created = true;
  }
  if (user.platformRole === "PLATFORM_ADMIN") return console.log(`[platform-admin] ${email} is already a platform admin.`);

  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { platformRole: "PLATFORM_ADMIN" } }),
    db.auditLog.create({
      data: { action: "platform.admin.granted", entityType: "User", entityId: user.id, metadata: { via: "command line", newAccount: created } },
    }),
  ]);
  console.log(`[platform-admin] ${user.name} <${email}> is now a platform admin.`);
  if (created) console.log('[platform-admin] New account: they should open the sign-in page and use "Forgot your password?" to set a password.');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

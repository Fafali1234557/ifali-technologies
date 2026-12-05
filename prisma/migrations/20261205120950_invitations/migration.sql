-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED');

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "SchoolRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invitedById" UUID NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedUserId" UUID,
    "revokedAt" TIMESTAMP(3),
    "sendCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invitations_tokenHash_key" ON "invitations"("tokenHash");

-- CreateIndex
CREATE INDEX "invitations_schoolId_status_createdAt_idx" ON "invitations"("schoolId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_schoolId_id_key" ON "invitations"("schoolId", "id");

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────
-- Hand-written rules (Prisma cannot express these in schema.prisma)
-- ─────────────────────────────────────────────────────────────

-- Emails are stored in lower case, so "Ama@x.com" and "ama@x.com" are the same person.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_email_lowercase"
  CHECK ("email" = lower("email") AND length("email") BETWEEN 3 AND 254);

-- A token hash is a 64-character SHA-256 hex string, never a raw token.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_token_hash_format"
  CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');

-- The status and its dates must agree.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_status_dates"
  CHECK (
    ("status" = 'PENDING'  AND "acceptedAt" IS NULL AND "revokedAt" IS NULL) OR
    ("status" = 'ACCEPTED' AND "acceptedAt" IS NOT NULL AND "acceptedUserId" IS NOT NULL) OR
    ("status" = 'REVOKED'  AND "revokedAt" IS NOT NULL)
  );

-- At most one open invitation per school, email and role.
CREATE UNIQUE INDEX "invitations_one_pending_per_email_role"
  ON "invitations" ("schoolId", "email", "role") WHERE "status" = 'PENDING';

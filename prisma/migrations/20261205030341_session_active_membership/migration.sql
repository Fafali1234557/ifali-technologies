-- A session now remembers which membership (school + role) the user is working as,
-- instead of only the school. A user can hold two roles in one school (e.g. teacher and parent).
-- Rename keeps any existing values' column; values are re-validated on every request anyway.
ALTER TABLE "sessions" RENAME COLUMN "activeSchoolId" TO "activeMembershipId";

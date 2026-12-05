-- Parent portal: a guardian record can be linked to a PARENT account (school membership).
-- The column guardians."membershipId" already exists (Phase 6); these rules guard it.

-- Only a PARENT membership of the same school can be linked to a guardian.
-- (The composite foreign key already guarantees the same school.)
CREATE FUNCTION guardian_portal_must_be_parent() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."membershipId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "school_memberships"
     WHERE "id" = NEW."membershipId" AND "schoolId" = NEW."schoolId" AND "role" = 'PARENT'
  ) THEN
    RAISE EXCEPTION 'only a parent account can be linked to a guardian'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guardians_portal_must_be_parent
  BEFORE INSERT OR UPDATE OF "membershipId" ON "guardians"
  FOR EACH ROW EXECUTE FUNCTION guardian_portal_must_be_parent();

-- A membership's role cannot change while it is linked to a guardian
-- (otherwise, say, a teacher account could end up seeing a family's fees).
CREATE FUNCTION membership_role_locked_while_parent() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."role" <> OLD."role" AND EXISTS (
    SELECT 1 FROM "guardians" WHERE "membershipId" = OLD."id"
  ) THEN
    RAISE EXCEPTION 'unlink this parent from their children before changing the role'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER school_memberships_role_locked_while_parent
  BEFORE UPDATE OF "role" ON "school_memberships"
  FOR EACH ROW EXECUTE FUNCTION membership_role_locked_while_parent();

-- Fast "which children does this parent account have" lookups.
CREATE INDEX "guardians_schoolId_membershipId_idx" ON "guardians" ("schoolId", "membershipId") WHERE "membershipId" IS NOT NULL;

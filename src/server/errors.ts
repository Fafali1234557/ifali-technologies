/**
 * Errors used for access control. They carry no sensitive detail, so they are
 * safe to turn into user-facing messages.
 */

/** The person is not signed in (or their session has expired or been revoked). */
export class UnauthenticatedError extends Error {
  readonly code = "UNAUTHENTICATED" as const;
  constructor() {
    super("You need to sign in.");
    this.name = "UnauthenticatedError";
  }
}

/** The person is signed in but has no active school membership to work in. */
export class NoSchoolAccessError extends Error {
  readonly code = "NO_SCHOOL_ACCESS" as const;
  constructor() {
    super("Your account is not linked to an active school.");
    this.name = "NoSchoolAccessError";
  }
}

/** The person's role does not allow this action. */
export class ForbiddenError extends Error {
  readonly code = "FORBIDDEN" as const;
  constructor(readonly permission?: string) {
    super("You do not have permission to do this.");
    this.name = "ForbiddenError";
  }
}

/**
 * The record does not exist *for this school*. We deliberately use the same error
 * whether the record is missing or belongs to another school, so an attacker cannot
 * learn that another school's record exists.
 */
export class NotFoundError extends Error {
  readonly code = "NOT_FOUND" as const;
  constructor() {
    super("Not found.");
    this.name = "NotFoundError";
  }
}

/** A query on school-owned data was attempted without a school scope. A programming bug. */
export class TenantScopeError extends Error {
  readonly code = "TENANT_SCOPE" as const;
  constructor(message: string) {
    super(message);
    this.name = "TenantScopeError";
  }
}

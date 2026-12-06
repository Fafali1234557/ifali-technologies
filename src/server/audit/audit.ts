import type { Prisma } from "@/generated/prisma/client";

/**
 * Names of audited events. Keep this list explicit so audit entries are consistent
 * and searchable. Add new names as modules are built.
 */
export type AuditAction =
  | "auth.sign_in.succeeded"
  | "auth.sign_in.failed"
  | "auth.sign_out"
  | "tenant.membership.selected"
  | "tenant.access.denied"
  | "access.denied.page"
  | "access.denied.action"
  | "school.profile.updated"
  | "school.branding.updated"
  | "school.logo.updated"
  | "school.logo.removed"
  | "school.preferences.updated"
  | "academic.year.created"
  | "academic.year.updated"
  | "academic.year.deleted"
  | "academic.year.set_current"
  | "academic.term.created"
  | "academic.term.updated"
  | "academic.term.deleted"
  | "academic.term.set_current"
  | "user.invited"
  | "user.invite.resent"
  | "user.invite.revoked"
  | "user.invite.accepted"
  | "user.account.created"
  | "membership.suspended"
  | "membership.reactivated"
  | "auth.password.reset_requested"
  | "auth.password.reset"
  | "auth.password.reset_throttled"
  | "email.send_failed"
  | "class.created"
  | "class.updated"
  | "class.archived"
  | "class.restored"
  | "class.teacher.assigned"
  | "class.teacher.removed"
  | "class.teacher.class_teacher_changed"
  | "student.registered"
  | "student.updated"
  | "student.status_changed"
  | "student.placed"
  | "guardian.linked"
  | "guardian.updated"
  | "guardian.link_updated"
  | "guardian.unlinked"
  | "guardian.portal_linked"
  | "guardian.portal_unlinked"
  | "fee.category.created"
  | "fee.category.updated"
  | "fee.category.archived"
  | "fee.category.restored"
  | "fee.structure.created"
  | "fee.structure.updated"
  | "fee.structure.status_changed"
  | "fee.structure.duplicated"
  | "invoice.issued"
  | "invoice.class_issued"
  | "invoice.voided"
  | "payment.recorded"
  | "payment.reversed"
  | "platform.school.created"
  | "platform.school.suspended"
  | "platform.school.reactivated"
  | "platform.admin.granted"
  | "platform.admin.revoked"
  | "platform.plan.created"
  | "platform.plan.updated"
  | "platform.subscription.started"
  | "platform.subscription.plan_changed"
  | "platform.subscription.extended"
  | "platform.subscription.payment_recorded"
  | "platform.subscription.payment_reversed";

export type AuditEntry = {
  action: AuditAction;
  schoolId?: string | null;
  actorUserId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  /** Small, non-sensitive details only. Never passwords, tokens or full personal records. */
  metadata?: Prisma.InputJsonObject;
  ipAddress?: string | null;
  userAgent?: string | null;
};

/** Anything that can create an audit row: the client, a transaction, or a school-scoped client. */
type AuditWriter = {
  auditLog: { create(args: { data: Prisma.AuditLogUncheckedCreateInput }): PromiseLike<unknown> };
};

/**
 * Appends an entry to the audit log. The database refuses edits and deletes of
 * audit rows (see the init migration), so entries are permanent.
 *
 * Pass a transaction client when the audited change is part of a transaction,
 * so the change and its audit entry are saved together or not at all.
 */
export async function writeAudit(client: AuditWriter, entry: AuditEntry): Promise<void> {
  await client.auditLog.create({
    data: {
      action: entry.action,
      schoolId: entry.schoolId ?? null,
      actorUserId: entry.actorUserId ?? null,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata,
      ipAddress: entry.ipAddress ?? null,
      userAgent: entry.userAgent?.slice(0, 400) ?? null,
    },
  });
}

/**
 * Like writeAudit, but never throws. Use only where failing to audit must not
 * break the user's request (e.g. logging a failed sign-in). Failures are logged
 * to the server console.
 */
export async function writeAuditSafely(client: AuditWriter, entry: AuditEntry): Promise<void> {
  try {
    await writeAudit(client, entry);
  } catch (error) {
    console.error("[audit] failed to write audit entry", entry.action, error);
  }
}

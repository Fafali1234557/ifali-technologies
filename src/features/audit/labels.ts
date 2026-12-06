import type { AuditAction } from "@/server/audit/audit";

/** Plain-English names for audit events. A type error appears here if a new event has no name. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  "auth.sign_in.succeeded": "Signed in",
  "auth.sign_in.failed": "Sign-in failed",
  "auth.sign_out": "Signed out",
  "tenant.membership.selected": "Opened this school",
  "tenant.access.denied": "Was refused access to the school",
  "access.denied.page": "Was refused a page",
  "access.denied.action": "Was refused an action",
  "school.profile.updated": "Updated the school profile",
  "school.branding.updated": "Updated the school colours",
  "school.logo.updated": "Changed the school logo",
  "school.logo.removed": "Removed the school logo",
  "school.preferences.updated": "Updated school preferences",
  "academic.year.created": "Added an academic year",
  "academic.year.updated": "Edited an academic year",
  "academic.year.deleted": "Deleted an academic year",
  "academic.year.set_current": "Set the current academic year",
  "academic.term.created": "Added a term",
  "academic.term.updated": "Edited a term",
  "academic.term.deleted": "Deleted a term",
  "academic.term.set_current": "Set the current term",
  "user.invited": "Invited someone",
  "user.invite.resent": "Re-sent an invitation",
  "user.invite.revoked": "Cancelled an invitation",
  "user.invite.accepted": "Accepted an invitation",
  "user.account.created": "Created their account",
  "membership.suspended": "Suspended someone's access",
  "membership.reactivated": "Restored someone's access",
  "auth.password.reset_requested": "Asked for a password reset",
  "auth.password.reset_throttled": "Password reset email held back (too many)",
  "auth.password.reset": "Reset their password",
  "email.send_failed": "An email could not be sent",
  "class.created": "Added a class",
  "class.updated": "Edited a class",
  "class.archived": "Archived a class",
  "class.restored": "Restored a class",
  "class.teacher.assigned": "Assigned a teacher to a class",
  "class.teacher.removed": "Removed a teacher from a class",
  "class.teacher.class_teacher_changed": "Changed the class teacher",
  "student.registered": "Registered a student",
  "student.updated": "Edited a student",
  "student.status_changed": "Changed a student's status",
  "student.placed": "Placed a student in a class",
  "guardian.linked": "Added a guardian",
  "guardian.updated": "Edited a guardian",
  "guardian.link_updated": "Changed a guardian's relationship",
  "guardian.unlinked": "Removed a guardian",
  "guardian.portal_linked": "Gave a parent portal access",
  "guardian.portal_unlinked": "Removed a parent's portal access",
  "fee.category.created": "Added a fee category",
  "fee.category.updated": "Edited a fee category",
  "fee.category.archived": "Archived a fee category",
  "fee.category.restored": "Restored a fee category",
  "fee.structure.created": "Created a fee structure",
  "fee.structure.updated": "Edited a fee structure",
  "fee.structure.status_changed": "Changed a fee structure's status",
  "fee.structure.duplicated": "Copied a fee structure",
  "invoice.issued": "Issued an invoice",
  "invoice.class_issued": "Issued invoices to a class",
  "invoice.voided": "Voided an invoice",
  "payment.recorded": "Recorded a payment",
  "payment.reversed": "Reversed a payment",
  "platform.school.created": "IFALI set up this school",
  "platform.school.suspended": "IFALI suspended this school",
  "platform.school.reactivated": "IFALI reactivated this school",
  "platform.admin.granted": "Was made an IFALI platform admin",
  "platform.admin.revoked": "Stopped being an IFALI platform admin",
  "platform.plan.created": "IFALI added a price plan",
  "platform.plan.updated": "IFALI changed a price plan",
  "platform.subscription.started": "IFALI started this school’s subscription",
  "platform.subscription.plan_changed": "IFALI changed this school’s plan",
  "platform.subscription.extended": "IFALI extended this school’s subscription",
  "platform.subscription.payment_recorded": "IFALI recorded a subscription payment",
  "platform.subscription.payment_reversed": "IFALI reversed a subscription payment",
};

export function auditActionLabel(action: string): string {
  return (AUDIT_ACTION_LABELS as Record<string, string>)[action] ?? action;
}

/** Where an audited record can be opened, if it has a page. */
export function auditEntityHref(entityType: string | null, entityId: string | null): string | null {
  if (!entityType || !entityId || !/^[0-9a-f-]{36}$/i.test(entityId)) return null;
  switch (entityType) {
    case "Student":
      return `/students/${entityId}`;
    case "SchoolClass":
      return `/classes/${entityId}`;
    case "StudentInvoice":
      return `/invoices/${entityId}`;
    case "Payment":
      return `/payments/${entityId}`;
    case "FeeStructure":
      return `/fees/${entityId}`;
    default:
      return null;
  }
}

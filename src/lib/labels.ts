import type { SchoolRole } from "@/generated/prisma/enums";

export const ROLE_LABELS: Record<SchoolRole, string> = {
  SCHOOL_ADMIN: "School administrator",
  TEACHER: "Teacher",
  ACCOUNTANT: "Accountant",
  PARENT: "Parent / guardian",
};

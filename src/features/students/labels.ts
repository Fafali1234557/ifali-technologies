import type { BadgeTone } from "@/components/ui/badge";
import type { AdmissionStatus, EnrollmentStatus, Gender } from "@/generated/prisma/enums";

export const ADMISSION_STATUS_LABELS: Record<AdmissionStatus, string> = {
  PENDING: "Pending",
  ADMITTED: "Admitted",
  REJECTED: "Not admitted",
  WITHDRAWN: "Withdrawn",
};

export const ADMISSION_STATUS_TONES: Record<AdmissionStatus, BadgeTone> = {
  PENDING: "warning",
  ADMITTED: "success",
  REJECTED: "neutral",
  WITHDRAWN: "danger",
};

/** The button text for moving TO a status. */
export const STATUS_ACTION_LABELS: Record<AdmissionStatus, string> = {
  PENDING: "Reconsider application",
  ADMITTED: "Admit",
  REJECTED: "Decline application",
  WITHDRAWN: "Withdraw from school",
};

export const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatus, string> = {
  ACTIVE: "Current",
  TRANSFERRED: "Moved to another class",
  COMPLETED: "Completed the year",
  WITHDRAWN: "Left the school",
};

export const GENDER_LABELS: Record<Gender, string> = { MALE: "Male", FEMALE: "Female" };

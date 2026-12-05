import type { BadgeTone } from "@/components/ui/badge";
import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Cash",
  MOBILE_MONEY: "Mobile money",
  BANK_TRANSFER: "Bank transfer / deposit",
  CHEQUE: "Cheque",
  OTHER: "Other",
};

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: BadgeTone }> = {
  RECORDED: { label: "Received", tone: "success" },
  REVERSED: { label: "Reversed", tone: "neutral" },
};

import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Payments" };

export default function PaymentsPage() {
  return (
    <GuardedPage page="/payments">
      {() => (
        <ModulePlaceholder
          title="Payments"
          description="Money received, with receipts."
          phase={8}
          plannedFeatures={["Record cash, bank, Mobile Money and other payments", "Partial and multiple payments per invoice", "Receipts, reversals and a full audit trail"]}
        />
      )}
    </GuardedPage>
  );
}

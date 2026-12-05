import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Fees & payments" };

export default function MyFeesPage() {
  return (
    <GuardedPage page="/my-fees">
      {() => (
        <ModulePlaceholder
          title="Fees & payments"
          description="Invoices, balances and receipts for your children."
          phase={8}
          plannedFeatures={["Outstanding fees per child", "Payment history and downloadable receipts"]}
        />
      )}
    </GuardedPage>
  );
}

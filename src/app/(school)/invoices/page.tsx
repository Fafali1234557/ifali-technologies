import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Invoices" };

export default function InvoicesPage() {
  return (
    <GuardedPage page="/invoices">
      {() => (
        <ModulePlaceholder
          title="Invoices"
          description="Bills issued to students."
          phase={7}
          plannedFeatures={["Generate invoices for a student or a whole class", "Unique invoice numbers per school", "Track issued, part-paid and paid invoices"]}
        />
      )}
    </GuardedPage>
  );
}

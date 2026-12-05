import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <GuardedPage page="/reports">
      {() => (
        <ModulePlaceholder
          title="Reports"
          description="Financial summaries for your school."
          phase={9}
          plannedFeatures={["Total invoiced, collected and outstanding", "Payment summaries by period and method"]}
        />
      )}
    </GuardedPage>
  );
}

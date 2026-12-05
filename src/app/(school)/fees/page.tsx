import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Fee structures" };

export default function FeeStructuresPage() {
  return (
    <GuardedPage page="/fees">
      {() => (
        <ModulePlaceholder
          title="Fee structures"
          description="Fee categories and the fees charged per class and term."
          phase={7}
          plannedFeatures={["Fee categories such as tuition and PTA dues", "Fee structures per class, academic year and term", "Authorised discounts"]}
        />
      )}
    </GuardedPage>
  );
}

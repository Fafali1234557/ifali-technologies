import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Admissions" };

export default function AdmissionsPage() {
  return (
    <GuardedPage page="/admissions">
      {() => (
        <ModulePlaceholder
          title="Admissions"
          description="Register new students and track their admission status."
          phase={6}
          plannedFeatures={["Register students with unique admission numbers", "Record parents, guardians and emergency contacts", "Pending, admitted, rejected and withdrawn statuses"]}
        />
      )}
    </GuardedPage>
  );
}

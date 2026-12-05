import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "School settings" };

export default function SchoolSettingsPage() {
  return (
    <GuardedPage page="/settings">
      {() => (
        <ModulePlaceholder
          title="School settings"
          description="Your school's profile, branding and academic calendar."
          phase={3}
          plannedFeatures={["School name, logo, contacts and brand colours", "Academic years and terms", "Currency, date format and time zone"]}
        />
      )}
    </GuardedPage>
  );
}

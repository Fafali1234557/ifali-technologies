import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Classes" };

export default function ClassesPage() {
  return (
    <GuardedPage page="/classes">
      {() => (
        <ModulePlaceholder
          title="Classes"
          description="Your school's classes, teachers and rosters."
          phase={5}
          plannedFeatures={["Create, edit and archive classes", "Assign teachers and students", "Class capacity and rosters per academic year"]}
        />
      )}
    </GuardedPage>
  );
}

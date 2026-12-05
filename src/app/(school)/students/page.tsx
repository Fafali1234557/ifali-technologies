import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Students" };

export default function StudentsPage() {
  return (
    <GuardedPage page="/students">
      {() => (
        <ModulePlaceholder
          title="Students"
          description="Every student in your school, with search and filters."
          phase={6}
          plannedFeatures={["Searchable, paginated student list", "Student profiles with guardians and emergency contacts", "Class history across academic years"]}
        />
      )}
    </GuardedPage>
  );
}

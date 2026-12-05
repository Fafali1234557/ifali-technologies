import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Users & access" };

export default function UsersAccessPage() {
  return (
    <GuardedPage page="/users">
      {() => (
        <ModulePlaceholder
          title="Users & access"
          description="Who can sign in to your school, and their roles."
          phase={4}
          plannedFeatures={["Invite teachers, accountants and parents", "Suspend or restore access", "Change roles"]}
        />
      )}
    </GuardedPage>
  );
}

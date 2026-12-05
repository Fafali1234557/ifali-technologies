import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "My children" };

export default function MyChildrenPage() {
  return (
    <GuardedPage page="/children">
      {() => (
        <ModulePlaceholder
          title="My children"
          description="Your children's school information."
          phase={6}
          plannedFeatures={["Class and school information for each linked child"]}
        />
      )}
    </GuardedPage>
  );
}

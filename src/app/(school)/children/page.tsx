import { GraduationCap } from "lucide-react";
import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ChildCards } from "@/features/parent/components/child-cards";
import { loadMyChildren } from "@/server/data/parent-portal";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "My children" };

export default function MyChildrenPage() {
  return <GuardedPage page="/children">{(ctx) => <MyChildren ctx={ctx} />}</GuardedPage>;
}

async function MyChildren({ ctx }: { ctx: TenantContext }) {
  const { children, currency } = await loadMyChildren(ctx);
  return (
    <div className="space-y-6">
      <PageHeader title="My children" description={`At ${ctx.school.name}`} />
      {children.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={GraduationCap}
              title="No children linked yet"
              description="Ask the school office to link your account to your child's record. They will need the email address you sign in with."
            />
          </CardBody>
        </Card>
      ) : (
        <ChildCards items={children} currency={currency} />
      )}
    </div>
  );
}

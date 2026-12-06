import { Layers } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { AddPlanButton, PlanRowActions } from "@/features/platform/components/plan-dialogs";
import { formatMoney } from "@/lib/money";
import { loadPlatformPlans } from "@/server/data/platform";

export const metadata: Metadata = { title: "Plans · IFALI platform" };

export default function PlansPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Plans />
    </Suspense>
  );
}

function period(months: number): string {
  if (months === 12) return "year";
  return months === 1 ? "month" : `${months} months`;
}

async function Plans() {
  const plans = await loadPlatformPlans();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Plans"
        description="What IFALI offers schools. Each plan has a limit on current students. Plans are never deleted; stop offering one instead."
        actions={<AddPlanButton />}
      />
      {plans.length === 0 ? (
        <EmptyState icon={Layers} title="No plans yet" description="Add a plan before setting up a school." />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Plan</TH>
                  <TH>Most students</TH>
                  <TH>Price</TH>
                  <TH>Schools</TH>
                  <TH className="text-right">
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {plans.map((p) => (
                  <TR key={p.id}>
                    <TD>
                      <span className="flex items-center gap-2 font-medium text-slate-900">
                        {p.name}
                        {!p.isActive && <Badge>Not offered</Badge>}
                      </span>
                      {p.description && <span className="block text-xs whitespace-normal text-slate-500">{p.description}</span>}
                    </TD>
                    <TD>{p.studentLimit.toLocaleString("en-US")}</TD>
                    <TD>
                      {formatMoney(p.price)} per {period(p.periodMonths)}
                    </TD>
                    <TD>{p.schools}</TD>
                    <TD className="text-right">
                      <PlanRowActions plan={p} isActive={p.isActive} schools={p.schools} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </Card>
      )}
    </div>
  );
}

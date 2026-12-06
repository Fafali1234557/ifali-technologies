import { Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { SCHOOL_STATUS_LABELS, SUBSCRIPTION_TONES, platformDate } from "@/features/platform/labels";
import { SUBSCRIPTION_STATE_LABELS } from "@/lib/subscription";
import { loadPlatformSchools } from "@/server/data/platform";
import type { PlatformSchoolRow } from "@/server/services/platform";

export const metadata: Metadata = { title: "Schools · IFALI platform" };

export default function PlatformHomePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SchoolsPage />
    </Suspense>
  );
}

async function SchoolsPage() {
  const { schools } = await loadPlatformSchools();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Schools"
        description="Every school on IFALI SMS. You can set schools up and switch them off and on; you can't see their students or fees."
        actions={
          <Link href="/platform/schools/new" className={buttonClasses()}>
            <Plus aria-hidden className="size-4" /> Add a school
          </Link>
        }
      />
      <SchoolList schools={schools} />
    </div>
  );
}

function SchoolList({ schools }: { schools: PlatformSchoolRow[] }) {
  if (schools.length === 0) {
    return <EmptyState icon={Building2} title="No schools yet" description="Add the first school to get started." />;
  }
  return (
    <Card>
      <div className="overflow-x-auto">
        <Table>
          <THead>
            <TR>
              <TH>School</TH>
              <TH>Status</TH>
              <TH>Subscription</TH>
              <TH>Students</TH>
              <TH>School admins</TH>
              <TH>Added</TH>
            </TR>
          </THead>
          <TBody>
            {schools.map((s) => {
              const status = SCHOOL_STATUS_LABELS[s.status] ?? {
                label: s.status,
                tone: "neutral" as const,
              };
              return (
                <TR key={s.id}>
                  <TD>
                    <Link href={`/platform/schools/${s.id}`} className="font-medium text-brand-600 hover:underline">
                      {s.name}
                    </Link>
                  </TD>
                  <TD>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </TD>
                  <TD>
                    {s.subscription ? (
                      <span className="flex flex-col gap-0.5">
                        <span className="flex items-center gap-2">
                          {s.subscription.planName}
                          <Badge tone={SUBSCRIPTION_TONES[s.subscription.state]}>{SUBSCRIPTION_STATE_LABELS[s.subscription.state]}</Badge>
                        </span>
                        <span className="text-xs text-slate-500">
                          {s.subscription.state === "GRACE" || s.subscription.state === "LOCKED" ? "Ended" : "Until"}{" "}
                          {platformDate.format(new Date(s.subscription.endsAt))}
                        </span>
                      </span>
                    ) : (
                      <Badge tone="warning">No plan</Badge>
                    )}
                  </TD>
                  <TD>
                    {s.currentStudents.toLocaleString("en-US")}
                    {s.subscription && <span className="text-slate-500"> of {s.subscription.studentLimit.toLocaleString("en-US")}</span>}
                  </TD>
                  <TD>
                    {s.activeAdmins > 0 ? (
                      s.activeAdmins
                    ) : s.pendingAdminEmail ? (
                      <span className="text-slate-600">Invited: {s.pendingAdminEmail}</span>
                    ) : (
                      <Badge tone="warning">None</Badge>
                    )}
                  </TD>
                  <TD>{platformDate.format(new Date(s.createdAt))}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </div>
    </Card>
  );
}

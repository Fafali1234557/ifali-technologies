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
import { SCHOOL_STATUS_LABELS, platformDate } from "@/features/platform/labels";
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
              <TH>School admins</TH>
              <TH>Added</TH>
            </TR>
          </THead>
          <TBody>
            {schools.map((s) => {
              const status = SCHOOL_STATUS_LABELS[s.status] ?? { label: s.status, tone: "neutral" as const };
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

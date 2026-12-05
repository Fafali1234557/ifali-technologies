import { ShieldCheck, Users } from "lucide-react";
import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { SchoolRole } from "@/generated/prisma/enums";
import { ROLE_LABELS } from "@/lib/labels";
import { getSchoolOverview } from "@/server/data/school-overview";
import type { TenantContext } from "@/server/tenant/resolve";
import { ROLE_PERMISSIONS } from "@/server/permissions/roles";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  // The school and role come from the server-side session. Nothing from the URL.
  return <GuardedPage page="/dashboard">{(ctx) => <Dashboard ctx={ctx} />}</GuardedPage>;
}

async function Dashboard({ ctx }: { ctx: TenantContext }) {
  const overview = await getSchoolOverview(ctx);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${overview.user.name}`}
        description={`${ctx.school.name} · ${ROLE_LABELS[ctx.role]}`}
      />

      <Alert tone="info" title="Foundation build">
        Role-specific dashboards with real school figures arrive in Phase 9, once students,
        classes and fees exist.
      </Alert>

      {overview.memberCounts && (
        <section aria-labelledby="members-heading" className="space-y-3">
          <h2 id="members-heading" className="flex items-center gap-2 font-semibold">
            <Users aria-hidden className="size-4 text-brand-500" /> Active accounts in this school
          </h2>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(ROLE_LABELS) as SchoolRole[]).map((role) => (
              <Card key={role} className="p-5">
                <dt className="text-sm text-slate-600">{ROLE_LABELS[role]}</dt>
                <dd className="mt-1 font-display text-3xl font-bold tabular-nums text-slate-900">
                  {overview.memberCounts?.[role] ?? 0}
                </dd>
              </Card>
            ))}
          </dl>
        </section>
      )}

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck aria-hidden className="size-4 text-brand-500" /> What your role can do
            </span>
          }
          description="These permissions decide which menus and pages you can open."
        />
        <CardBody>
          <ul className="flex flex-wrap gap-2">
            {ROLE_PERMISSIONS[ctx.role].map((permission) => (
              <li key={permission} className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700">
                {permission}
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}

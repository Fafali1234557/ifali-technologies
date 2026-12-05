import { ShieldCheck, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import type { SchoolRole } from "@/generated/prisma/enums";
import { ROLE_LABELS } from "@/lib/labels";
import { getSchoolOverview } from "@/server/data/school-overview";
import { ROLE_PERMISSIONS } from "@/server/permissions/roles";
import { requireTenantContext } from "@/server/tenant/context";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  // The school and role come from the server-side session. Nothing from the URL.
  const ctx = await requireTenantContext();
  const overview = await getSchoolOverview(ctx);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              IFALI SMS
            </p>
            <p className="font-display text-lg font-bold tracking-tight">{ctx.school.name}</p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/select-school"
              className="text-sm font-medium text-brand-600 hover:underline"
            >
              Switch school
            </Link>
            <SignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <section className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Welcome, {overview.user.name}
          </h1>
          <p className="text-sm text-slate-600">
            Signed in as {overview.user.email} · {ROLE_LABELS[ctx.role]}
          </p>
        </section>

        {overview.memberCounts && (
          <section aria-labelledby="members-heading" className="space-y-3">
            <h2 id="members-heading" className="flex items-center gap-2 font-semibold">
              <Users aria-hidden className="size-4 text-brand-500" /> Active accounts in this
              school
            </h2>
            <dl className="grid gap-3 sm:grid-cols-4">
              {(Object.keys(ROLE_LABELS) as SchoolRole[]).map((role) => (
                <div key={role} className="rounded-xl border border-slate-200 bg-white p-4">
                  <dt className="text-sm text-slate-600">{ROLE_LABELS[role]}</dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums">
                    {overview.memberCounts?.[role] ?? 0}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <section
          aria-labelledby="access-heading"
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
        >
          <h2 id="access-heading" className="flex items-center gap-2 font-semibold">
            <ShieldCheck aria-hidden className="size-4 text-brand-500" /> What your role can do
          </h2>
          <ul className="flex flex-wrap gap-2">
            {ROLE_PERMISSIONS[ctx.role].map((permission) => (
              <li
                key={permission}
                className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700"
              >
                {permission}
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500">
            Foundation build (Phase 1). Modules such as students, classes and fees arrive in later
            phases.
          </p>
        </section>
      </main>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-5xl animate-pulse space-y-6 px-6 py-8" aria-busy="true">
      <div className="h-8 w-64 rounded bg-slate-200" />
      <div className="grid gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-xl bg-slate-200" />
        ))}
      </div>
      <span className="sr-only">Loading your dashboard…</span>
    </div>
  );
}

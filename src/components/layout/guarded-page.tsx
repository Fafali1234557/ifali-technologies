import { Suspense, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import type { Permission } from "@/server/permissions/roles";
import { requirePageAccess } from "@/server/permissions/page-access";
import type { TenantContext } from "@/server/tenant/resolve";
import { AccessDenied } from "./access-denied";

type Render = (ctx: TenantContext) => ReactNode | Promise<ReactNode>;

/**
 * Wraps every signed-in page:
 * 1. Shows a loading placeholder at once (its own Suspense boundary, so moving
 *    between pages inside the app stays instant).
 * 2. Checks the session, school membership and permissions on the server.
 * 3. Renders <AccessDenied /> (and audits the attempt) if the role isn't allowed,
 *    otherwise calls `children` with the tenant context.
 *
 * Usage:  <GuardedPage page="/students">{(ctx) => <StudentList ctx={ctx} />}</GuardedPage>
 */
export function GuardedPage({
  page,
  fallback,
  children,
}: {
  /** The page's menu address (permissions come from the navigation config) or an explicit list. */
  page: string | Permission[];
  fallback?: ReactNode;
  children: Render;
}) {
  return (
    <Suspense fallback={fallback ?? <PageSkeleton />}>
      <Gate page={page} render={children} />
    </Suspense>
  );
}

async function Gate({ page, render }: { page: string | Permission[]; render: Render }) {
  const access = await requirePageAccess(page);
  if (!access.allowed) return <AccessDenied />;
  return <>{await render(access.ctx)}</>;
}

export function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-xl" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

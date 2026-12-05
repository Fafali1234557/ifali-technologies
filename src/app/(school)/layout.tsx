import { Suspense, type ReactNode } from "react";
import { MobileNav } from "@/components/layout/mobile-nav";
import { SchoolBrand } from "@/components/layout/school-brand";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { UserMenu } from "@/components/layout/user-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { getShellData } from "@/server/data/shell";

/**
 * The frame around every signed-in page: sidebar (desktop), top bar, mobile menu.
 *
 * The frame itself is static so it appears instantly. The parts that depend on who
 * is signed in (menu, school name, profile) stream in behind <Suspense>. Every page
 * still checks access itself; this layout is not a security check.
 */
export default function SchoolLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[16rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>

      <aside className="hidden border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <Suspense fallback={<SidebarSkeleton />}>
          <DesktopSidebar />
        </Suspense>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
          <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
            <Suspense fallback={<TopbarSkeleton />}>
              <Topbar />
            </Suspense>
          </div>
        </header>
        <main id="main" className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}

async function DesktopSidebar() {
  const shell = await getShellData();
  return (
    <>
      {shell.schoolColor && <SchoolColor color={shell.schoolColor} />}
      <div className="border-b border-slate-100 px-5 py-4">
        <SchoolBrand name={shell.schoolName} />
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-5">
        <SidebarNav sections={shell.navigation} />
      </div>
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400">
        IFALI Technologies
      </p>
    </>
  );
}

async function Topbar() {
  const shell = await getShellData();
  return (
    <>
      <MobileNav sections={shell.navigation} schoolName={shell.schoolName} />
      <p className="truncate font-semibold text-slate-900 lg:hidden">{shell.schoolName}</p>
      <div className="ml-auto">
        <UserMenu
          // A different person or role gets a brand-new menu, never the previous one's state.
          key={`${shell.user.email}:${shell.user.roleLabel}`}
          name={shell.user.name}
          email={shell.user.email}
          roleLabel={shell.user.roleLabel}
          canSwitch={shell.canSwitch}
        />
      </div>
    </>
  );
}

/** Applies the school's brand colour. The value is validated as #RRGGBB before it gets here. */
function SchoolColor({ color }: { color: string }) {
  return <style>{`:root{--school-primary:${color}}`}</style>;
}

function SidebarSkeleton() {
  return (
    <div className="space-y-6 px-5 py-4">
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-lg" />
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    </div>
  );
}

function TopbarSkeleton() {
  return (
    <div className="ml-auto flex items-center gap-2">
      <Skeleton className="size-8 rounded-full" />
      <Skeleton className="hidden h-4 w-28 sm:block" />
    </div>
  );
}

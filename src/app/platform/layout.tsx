import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { loadPlatformActor } from "@/server/data/platform";

/**
 * The frame of the IFALI platform area, where IFALI staff set up and manage schools.
 *
 * Nothing is shown until the platform admin check has passed: anyone else gets "page not found".
 * Each page also checks for itself, so this layout is not the only security check.
 */
export default function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <PageSkeleton />
        </div>
      }
    >
      <Frame>{children}</Frame>
    </Suspense>
  );
}

async function Frame({ children }: { children: ReactNode }) {
  const actor = await loadPlatformActor();
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Link href="/platform" className="flex items-center gap-2 font-display font-bold text-slate-900">
            <ShieldCheck aria-hidden className="size-5 text-brand-500" />
            IFALI platform
          </Link>
          <nav aria-label="Platform" className="ml-4 flex items-center gap-1 text-sm">
            <Link href="/platform" className="rounded-md px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
              Schools
            </Link>
            <Link href="/platform/plans" className="rounded-md px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
              Plans
            </Link>
            <Link href="/platform/payments" className="rounded-md px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100">
              Payments
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-right text-sm sm:block">
              <span className="block font-medium text-slate-900">{actor.name}</span>
              <span className="block text-xs text-slate-500">{actor.email}</span>
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {children}
      </main>
    </div>
  );
}

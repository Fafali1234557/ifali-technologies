"use client";

import { ArrowLeftRight, ChevronDown, LogOut, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";

/** Profile button in the top bar: who you are, switch school, sign out. */
export function UserMenu({
  name,
  email,
  roleLabel,
  canSwitch,
  isPlatformAdmin = false,
}: {
  name: string;
  email: string;
  roleLabel: string;
  canSwitch: boolean;
  isPlatformAdmin?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    try {
      await authClient.signOut();
    } finally {
      // Next.js may keep this screen in memory; reset so the next person starts clean.
      setOpen(false);
      setSigningOut(false);
    }
    router.replace("/sign-in");
    router.refresh();
  }

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

  const itemClass =
    "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={menuId}
        className="flex items-center gap-2 rounded-lg p-1.5 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        <span
          aria-hidden
          className="flex size-8 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white"
        >
          {initials}
        </span>
        <span className="hidden text-left sm:block">
          <span className="block max-w-40 truncate text-sm font-medium text-slate-900">{name}</span>
          <span className="block text-xs text-slate-500">{roleLabel}</span>
        </span>
        <ChevronDown aria-hidden className={cn("size-4 text-slate-400 transition", open && "rotate-180")} />
        <span className="sr-only">Account menu</span>
      </button>

      {open && (
        <div
          id={menuId}
          className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
        >
          <div className="border-b border-slate-100 px-3 py-2.5">
            <p className="truncate text-sm font-medium text-slate-900">{name}</p>
            <p className="truncate text-xs text-slate-500">{email}</p>
            <p className="mt-1 text-xs text-slate-500">{roleLabel}</p>
          </div>
          <div className="pt-1.5">
            {canSwitch && (
              <Link href="/select-school" className={itemClass} onClick={() => setOpen(false)}>
                <ArrowLeftRight aria-hidden className="size-4 text-slate-400" /> Switch school or role
              </Link>
            )}
            {isPlatformAdmin && (
              <Link href="/platform" className={itemClass} onClick={() => setOpen(false)}>
                <ShieldCheck aria-hidden className="size-4 text-slate-400" /> IFALI platform
              </Link>
            )}
            <button type="button" onClick={signOut} disabled={signingOut} className={itemClass}>
              <LogOut aria-hidden className="size-4 text-slate-400" />
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

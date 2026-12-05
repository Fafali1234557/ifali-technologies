"use client";

import { Menu, X } from "lucide-react";
import { useRef } from "react";
import type { NavSection } from "@/config/navigation";
import { SchoolBrand } from "./school-brand";
import { SidebarNav } from "./sidebar-nav";

/** Menu button + slide-in drawer for phones and tablets (hidden on large screens). */
export function MobileNav({
  sections,
  schoolName,
  logoUrl,
}: {
  sections: NavSection[];
  schoolName: string;
  logoUrl: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => ref.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        aria-label="Open menu"
        className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500 lg:hidden"
      >
        <Menu aria-hidden className="size-5" />
      </button>
      <dialog
        ref={ref}
        aria-label="Menu"
        onClick={(e) => {
          if (e.target === ref.current) close(); // tap on the dimmed backdrop
        }}
        className="m-0 h-dvh max-h-dvh w-72 max-w-[85vw] bg-white p-0 shadow-xl backdrop:bg-slate-950/40"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-4">
            <SchoolBrand name={schoolName} logoUrl={logoUrl} />
            <button
              type="button"
              onClick={close}
              aria-label="Close menu"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-4">
            <SidebarNav sections={sections} onNavigate={close} />
          </div>
        </div>
      </dialog>
    </>
  );
}

import { Building2, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ROLE_LABELS } from "@/lib/labels";
import { getTenantResolution, redirectWithoutSchool } from "@/server/tenant/context";
import { selectMembership } from "./actions";

export const metadata: Metadata = { title: "Choose a school" };

export default function SelectSchoolPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight">Choose where to work</h1>
          <p className="text-sm text-slate-600">
            Choose the school and role you want to work as.
          </p>
        </div>
        <Suspense fallback={<p className="text-sm text-slate-500">Loading your schools…</p>}>
          <Choices />
        </Suspense>
        <SignOutButton />
      </div>
    </main>
  );
}

async function Choices() {
  const resolution = await getTenantResolution();
  if (!resolution) redirect("/sign-in");
  if (resolution.kind === "no-access") return redirectWithoutSchool();

  const currentId = resolution.kind === "ok" ? resolution.context.membershipId : null;
  const choices = resolution.choices;

  return (
    <ul className="space-y-3">
      {choices.map((choice) => (
        <li key={choice.membershipId}>
          <form action={selectMembership}>
            <input type="hidden" name="membershipId" value={choice.membershipId} />
            <button
              type="submit"
              className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-brand-500 focus-visible:outline-2 focus-visible:outline-brand-500"
            >
              <Building2 aria-hidden className="size-5 text-brand-500" />
              <span className="flex-1">
                <span className="block font-medium text-slate-900">{choice.schoolName}</span>
                <span className="block text-sm text-slate-600">{ROLE_LABELS[choice.role]}</span>
              </span>
              {choice.membershipId === currentId ? (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                  Current
                </span>
              ) : (
                <ChevronRight aria-hidden className="size-4 text-slate-400" />
              )}
            </button>
          </form>
        </li>
      ))}
    </ul>
  );
}

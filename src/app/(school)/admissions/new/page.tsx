import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { PageHeader } from "@/components/ui/page-header";
import { AdmissionForm } from "@/features/students/components/admission-form";
import { loadPlacementClasses, loadSchoolToday } from "@/server/data/students";

export const metadata: Metadata = { title: "New admission" };

export default function NewAdmissionPage() {
  return (
    <GuardedPage page="/admissions">
      {async (ctx) => {
        const [classes, today] = await Promise.all([loadPlacementClasses(ctx), loadSchoolToday(ctx)]);
        return (
          <div className="mx-auto max-w-3xl space-y-6">
            <Link href="/admissions" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
              <ArrowLeft aria-hidden className="size-4" /> Admissions
            </Link>
            <PageHeader title="New admission" description="Register a student and their main parent or guardian. An admission number is given automatically." />
            <AdmissionForm classes={classes} today={today} />
          </div>
        );
      }}
    </GuardedPage>
  );
}

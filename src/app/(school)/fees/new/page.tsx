import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { StructureForm } from "@/features/fees/components/structure-form";
import { loadFeeFormOptions } from "@/server/data/fees";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "New fee structure" };

export default function NewFeeStructurePage() {
  return <GuardedPage page={["fees.manage"]}>{(ctx) => <NewStructure ctx={ctx} />}</GuardedPage>;
}

async function NewStructure({ ctx }: { ctx: TenantContext }) {
  const { years, categories, currency } = await loadFeeFormOptions(ctx);
  return (
    <div className="space-y-6">
      <Link href="/fees" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft aria-hidden className="size-4" /> Fee structures
      </Link>
      <PageHeader title="New fee structure" description="It starts as a draft. Activate it when the fees are right." />
      {years.length === 0 || categories.length === 0 ? (
        <Alert tone="warning">
          {years.length === 0 ? (
            <>
              Add an academic year in{" "}
              <Link href="/academic-calendar" className="font-medium underline">
                Academic calendar
              </Link>{" "}
              first.
            </>
          ) : (
            <>
              Add a fee category on the{" "}
              <Link href="/fees" className="font-medium underline">
                Fee structures
              </Link>{" "}
              page first.
            </>
          )}
        </Alert>
      ) : (
        <StructureForm years={years} categories={categories} currency={currency} />
      )}
    </div>
  );
}

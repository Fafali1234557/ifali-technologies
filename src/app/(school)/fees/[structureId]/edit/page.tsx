import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { PageHeader } from "@/components/ui/page-header";
import { StructureForm } from "@/features/fees/components/structure-form";
import { moneyInputValue } from "@/lib/money";
import { loadFeeFormOptions, loadFeeStructure } from "@/server/data/fees";
import { NotFoundError } from "@/server/errors";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Edit fee structure" };

export default function EditFeeStructurePage({ params }: PageProps<"/fees/[structureId]/edit">) {
  return <GuardedPage page={["fees.manage"]}>{async (ctx) => <EditStructure ctx={ctx} structureId={(await params).structureId} />}</GuardedPage>;
}

async function EditStructure({ ctx, structureId }: { ctx: TenantContext; structureId: string }) {
  let s: Awaited<ReturnType<typeof loadFeeStructure>>;
  try {
    s = await loadFeeStructure(ctx, structureId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  // Locked once invoices exist (the server refuses the save too); show the read-only page instead.
  if (!s.editable) redirect(`/fees/${s.id}`);
  const { years, categories, currency } = await loadFeeFormOptions(ctx);
  // An archived category still in use stays selectable for this structure.
  const known = new Set(categories.map((c) => c.id));
  const extra = s.items.filter((i) => !known.has(i.feeCategoryId)).map((i) => ({ id: i.feeCategoryId, name: `${i.categoryName} (archived)` }));

  return (
    <div className="space-y-6">
      <Link href={`/fees/${s.id}`} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft aria-hidden className="size-4" /> {s.name}
      </Link>
      <PageHeader title="Edit fee structure" />
      <StructureForm
        structureId={s.id}
        years={years}
        categories={[...categories, ...new Map(extra.map((e) => [e.id, e])).values()]}
        currency={currency}
        initial={{
          name: s.name,
          academicYearId: s.academicYear.id,
          academicTermId: s.term?.id ?? "",
          classId: s.class?.id ?? "",
          items: s.items.map((i) => ({ feeCategoryId: i.feeCategoryId, description: i.description, amount: moneyInputValue(i.amount) })),
        }}
      />
    </div>
  );
}

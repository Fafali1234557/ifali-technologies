import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { InvoiceForm } from "@/features/invoices/components/invoice-form";
import { loadInvoiceFormOptions, loadInvoiceStudent } from "@/server/data/fees";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "New invoice" };

export default function NewInvoicePage({ searchParams }: PageProps<"/invoices/new">) {
  return (
    <GuardedPage page={["invoices.manage"]}>
      {async (ctx) => {
        const student = (await searchParams).student;
        return <NewInvoice ctx={ctx} studentId={typeof student === "string" ? student : null} />;
      }}
    </GuardedPage>
  );
}

async function NewInvoice({ ctx, studentId }: { ctx: TenantContext; studentId: string | null }) {
  const [options, student] = await Promise.all([loadInvoiceFormOptions(ctx), studentId ? loadInvoiceStudent(ctx, studentId) : null]);
  return (
    <div className="space-y-6">
      <Link href="/invoices" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft aria-hidden className="size-4" /> Invoices
      </Link>
      <PageHeader title="New invoice" description="For one student. To bill a whole class, open an active fee structure and use Invoice a class." />
      {options.structures.length === 0 && (
        <Alert tone="info">
          There are no active fee structures yet, so you can only add charges by hand.{" "}
          <Link href="/fees" className="font-medium underline">
            Set up fees
          </Link>
          .
        </Alert>
      )}
      <InvoiceForm
        structures={options.structures}
        categories={options.categories}
        currency={options.currency}
        today={options.today}
        initialStudent={student}
      />
    </div>
  );
}

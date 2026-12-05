"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import {
  METHODS_NEEDING_REF,
  PAYMENT_METHODS,
  allocateOldestFirst,
  recordPaymentSchema,
  type RecordPaymentInput,
  type RecordPaymentOutput,
} from "@/features/payments/schemas";
import { formatCalendarDate } from "@/lib/dates";
import { applyServerErrors } from "@/lib/form-errors";
import { formatMoney, moneyInputValue, parseMoney } from "@/lib/money";
import { openInvoicesAction, recordPaymentAction, searchPaymentStudentsAction } from "@/server/actions/payments-actions";
import type { OpenInvoice, PaymentStudentOption } from "@/server/services/payments";

type Preset = { student: PaymentStudentOption; invoices: OpenInvoice[] } | null;

const FIELDS = ["studentId", "amount", "method", "transactionRef", "payerName", "note", "paidOn", "allocations"] as const;

/** Record money received: pick the student, enter the amount, and how it is split over their invoices. */
export function PaymentForm({ preset, today, currency, dateFormat }: { preset: Preset; today: string; currency: string; dateFormat: string }) {
  const toast = useToast();
  const router = useRouter();
  // One key per form: a double-click or a retry of THIS form can't record the money twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [student, setStudent] = useState<PaymentStudentOption | null>(preset?.student ?? null);
  const [invoices, setInvoices] = useState<OpenInvoice[]>(preset?.invoices ?? []);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<RecordPaymentInput, unknown, RecordPaymentOutput>({
    resolver: zodResolver(recordPaymentSchema),
    defaultValues: {
      studentId: preset?.student.id ?? "",
      amount: "",
      method: "CASH",
      transactionRef: "",
      payerName: "",
      note: "",
      paidOn: today,
      idempotencyKey,
      allocations: (preset?.invoices ?? []).map((i) => ({ invoiceId: i.id, amount: "" })),
    },
  });
  const method = useWatch({ control, name: "method" });
  const amountText = useWatch({ control, name: "amount" });
  const allocations = useWatch({ control, name: "allocations" });

  const owed = invoices.reduce((s, i) => s + i.balance, 0);
  const amount = parseMoney(String(amountText ?? "")) ?? 0;
  const allocated = (allocations ?? []).reduce((s, a) => s + (parseMoney(String(a?.amount ?? "")) ?? 0), 0);

  function split(pesewas: number) {
    const { split: parts } = allocateOldestFirst(pesewas, invoices.map((i) => ({ id: i.id, balance: i.balance })));
    invoices.forEach((inv, index) => setValue(`allocations.${index}.amount`, parts[inv.id] ? moneyInputValue(parts[inv.id]!) : ""));
  }

  async function chooseStudent(s: PaymentStudentOption | null) {
    setStudent(s);
    setInvoices([]);
    reset((v) => ({ ...v, studentId: s?.id ?? "", amount: "", allocations: [] }));
    if (!s) return;
    setLoadingInvoices(true);
    const r = await openInvoicesAction(s.id);
    setLoadingInvoices(false);
    if (!r.ok || !r.data) return void toast.error(r.ok ? "Student not found." : r.error);
    setInvoices(r.data.invoices);
    setValue("allocations", r.data.invoices.map((i) => ({ invoiceId: i.id, amount: "" })));
  }

  async function onSubmit(v: RecordPaymentOutput) {
    const r = await recordPaymentAction(v);
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, FIELDS));
    toast.success(r.data.duplicate ? `Already recorded as receipt ${r.data.receiptNumber}.` : `Payment recorded. Receipt ${r.data.receiptNumber}.`);
    router.push(`/payments/${r.data.id}`);
  }

  const needsRef = METHODS_NEEDING_REF.includes(method as (typeof PAYMENT_METHODS)[number]);
  const allocationError = (errors.allocations as { message?: string; root?: { message?: string } } | undefined);

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-6">
      <Card>
        <CardHeader title="Student" />
        <CardBody>
          <StudentPicker value={student} onChange={chooseStudent} currency={currency} error={errors.studentId?.message} />
        </CardBody>
      </Card>

      {student && (
        <>
          {loadingInvoices ? (
            <p className="text-sm text-slate-500">Loading invoices…</p>
          ) : invoices.length === 0 ? (
            <Alert tone="info">{student.name} has no unpaid invoices, so there is nothing to pay. Issue an invoice first.</Alert>
          ) : (
            <>
              <Card>
                <CardHeader title="Money received" description={`${student.name} owes ${formatMoney(owed, currency)} in total.`} />
                <CardBody className="space-y-5">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <FormField id="pay-amount" label={`Amount (${currency})`} required error={errors.amount?.message}>
                      <Input
                        id="pay-amount"
                        inputMode="decimal"
                        className="text-right tabular-nums"
                        aria-invalid={Boolean(errors.amount)}
                        {...register("amount", { onChange: (e) => split(parseMoney(e.target.value) ?? 0) })}
                      />
                    </FormField>
                    <FormField id="pay-date" label="Date received" required error={errors.paidOn?.message}>
                      <Input id="pay-date" type="date" max={today} {...register("paidOn")} />
                    </FormField>
                  </div>
                  {amount > owed && (
                    <p className="text-sm text-amber-800">
                      That is more than the {formatMoney(owed, currency)} owed. Record only what is owed; keep or return the rest.
                    </p>
                  )}
                  <div className="grid gap-5 sm:grid-cols-2">
                    <FormField id="pay-method" label="How it was paid" required error={errors.method?.message}>
                      <Select id="pay-method" {...register("method")}>
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {PAYMENT_METHOD_LABELS[m]}
                          </option>
                        ))}
                      </Select>
                    </FormField>
                    {method !== "CASH" && (
                      <FormField
                        id="pay-ref"
                        label={method === "CHEQUE" ? "Cheque number" : "Transaction reference"}
                        required={needsRef}
                        hint={method === "MOBILE_MONEY" ? "The transaction ID in the mobile money message." : undefined}
                        error={errors.transactionRef?.message}
                      >
                        <Input id="pay-ref" autoComplete="off" className="font-mono uppercase" aria-invalid={Boolean(errors.transactionRef)} {...register("transactionRef")} />
                      </FormField>
                    )}
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <FormField id="pay-payer" label="Paid by" hint="Optional, e.g. the parent's name." error={errors.payerName?.message}>
                      <Input id="pay-payer" {...register("payerName")} />
                    </FormField>
                    <FormField id="pay-note" label="Note" hint="Optional." error={errors.note?.message}>
                      <Input id="pay-note" {...register("note")} />
                    </FormField>
                  </div>
                </CardBody>
              </Card>

              <Card>
                <CardHeader
                  title="Put it towards"
                  description="Filled in oldest invoice first. Change the amounts if the parent asked for something else."
                />
                <CardBody className="space-y-3">
                  {invoices.map((inv, index) => (
                    <div key={inv.id} className="grid items-center gap-3 sm:grid-cols-[1fr_9rem]">
                      <input type="hidden" {...register(`allocations.${index}.invoiceId`)} />
                      <label htmlFor={`alloc-${index}`} className="text-sm">
                        <span className="font-mono text-xs font-medium text-slate-900">{inv.invoiceNumber}</span>{" "}
                        <span className="text-slate-700">{inv.title}</span>
                        <span className="block text-xs text-slate-500">
                          Owes {formatMoney(inv.balance, currency)} of {formatMoney(inv.total, currency)} · due {formatCalendarDate(inv.dueDate, dateFormat)}
                        </span>
                      </label>
                      <Input id={`alloc-${index}`} inputMode="decimal" placeholder="0.00" className="text-right tabular-nums" {...register(`allocations.${index}.amount`)} />
                    </div>
                  ))}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-sm">
                    <Button type="button" variant="ghost" size="sm" onClick={() => split(amount)}>
                      Fill in oldest first
                    </Button>
                    <span className={allocated === amount ? "text-slate-600" : "font-medium text-red-700"}>
                      Allocated {formatMoney(allocated, currency)} of {formatMoney(amount, currency)}
                    </span>
                  </div>
                  {(allocationError?.message || allocationError?.root?.message) && (
                    <p className="text-sm text-red-700">{allocationError?.message ?? allocationError?.root?.message}</p>
                  )}
                </CardBody>
              </Card>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => router.back()} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" loading={isSubmitting}>
                  {isSubmitting ? "Recording…" : "Record payment"}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </form>
  );
}

function StudentPicker({
  value,
  onChange,
  currency,
  error,
}: {
  value: PaymentStudentOption | null;
  onChange: (s: PaymentStudentOption | null) => void;
  currency: string;
  error?: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PaymentStudentOption[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      const r = await searchPaymentStudentsAction(term);
      if (!cancelled) {
        setResults(r.ok ? r.data : []);
        setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
        <div>
          <p className="font-medium text-slate-900">{value.name}</p>
          <p className="text-xs text-slate-500">
            {value.admissionNumber}
            {value.className ? ` · ${value.className}` : ""} · owes {formatMoney(value.balance, currency)}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          <X aria-hidden className="size-4" /> Change
        </Button>
      </div>
    );
  }

  const shown = q.trim().length >= 2 ? results : [];
  return (
    <FormField id="pay-student" label="Find a student" required hint="Type at least 2 letters of the name or admission number." error={error}>
      <div className="space-y-2">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <Input id="pay-student" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" autoComplete="off" aria-invalid={Boolean(error)} />
        </div>
        {searching && <p className="text-xs text-slate-500">Searching…</p>}
        {!searching && q.trim().length >= 2 && shown.length === 0 && <p className="text-sm text-slate-500">No student matches.</p>}
        {shown.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {shown.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onChange(s)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50">
                  <span>
                    <span className="font-medium text-slate-900">{s.name}</span>
                    <span className="block text-xs text-slate-500">
                      {s.admissionNumber}
                      {s.className ? ` · ${s.className}` : ""}
                    </span>
                  </span>
                  <span className="text-xs whitespace-nowrap text-slate-600">{s.balance > 0 ? `Owes ${formatMoney(s.balance, currency)}` : "Nothing owed"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </FormField>
  );
}

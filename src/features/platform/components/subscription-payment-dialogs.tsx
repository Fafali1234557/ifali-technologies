"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Banknote, Undo2 } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { FormField } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import { METHODS_NEEDING_REF, PAYMENT_METHODS, type PaymentMethodValue } from "@/features/payments/schemas";
import {
  recordSubscriptionPaymentSchema,
  reverseSubscriptionPaymentSchema,
  type RecordSubscriptionPaymentInput,
  type RecordSubscriptionPaymentOutput,
  type ReverseSubscriptionPaymentInput,
} from "@/features/platform/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { formatMoney, moneyInputValue, parseMoney } from "@/lib/money";
import { MAX_PERIODS_PER_PAYMENT, addMonths } from "@/lib/subscription";
import { recordSubscriptionPaymentAction, reverseSubscriptionPaymentAction } from "@/server/actions/platform-actions";
import { Actions, DialogButton } from "./subscription-dialogs";

const longDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" });

/** countFrom: the later of the current end date and now, worked out on the server. */
export type PaymentPlan = { planName: string; price: number; periodMonths: number; countFrom: string };

function periodLabel(months: number): string {
  if (months === 12) return "year";
  return months === 1 ? "month" : `${months} months`;
}

export function RecordSubscriptionPaymentButton({ schoolId, plan, today }: { schoolId: string; plan: PaymentPlan; today: string }) {
  return (
    <DialogButton
      label="Record payment"
      icon={<Banknote aria-hidden className="size-4" />}
      variant="primary"
      title="Record a subscription payment"
      description={`Money this school paid IFALI. ${plan.planName}: ${formatMoney(plan.price)} per ${periodLabel(plan.periodMonths)}. The end date moves forward from the current end date, or from today if that has passed.`}
    >
      {(close) => <RecordForm schoolId={schoolId} plan={plan} today={today} onDone={close} />}
    </DialogButton>
  );
}

function RecordForm({ schoolId, plan, today, onDone }: { schoolId: string; plan: PaymentPlan; today: string; onDone: () => void }) {
  const toast = useToast();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<RecordSubscriptionPaymentInput, unknown, RecordSubscriptionPaymentOutput>({
    resolver: zodResolver(recordSubscriptionPaymentSchema),
    defaultValues: {
      periods: 1,
      amount: moneyInputValue(plan.price),
      method: "MOBILE_MONEY",
      reference: "",
      paidOn: today,
      note: "",
      idempotencyKey,
    },
  });
  const periods = Number(useWatch({ control, name: "periods" })) || 0;
  const method = useWatch({ control, name: "method" }) as PaymentMethodValue;
  const amount = parseMoney(String(useWatch({ control, name: "amount" }) ?? ""));
  const validPeriods = Number.isInteger(periods) && periods >= 1 && periods <= MAX_PERIODS_PER_PAYMENT;
  const expected = validPeriods ? plan.price * periods : null;
  const from = new Date(plan.countFrom);
  const until = validPeriods ? addMonths(from, periods * plan.periodMonths) : null;

  async function onSubmit(values: RecordSubscriptionPaymentOutput) {
    const result = await recordSubscriptionPaymentAction(schoolId, values);
    if (!result.ok) {
      return void toast.error(applyServerErrors(result, setError, ["periods", "amount", "method", "reference", "paidOn", "note"] as const));
    }
    toast.success(
      result.data.duplicate
        ? `Already recorded as ${result.data.receiptNumber}.`
        : `Recorded ${result.data.receiptNumber}. Paid until ${longDate.format(new Date(result.data.until))}.`,
    );
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="subpay-periods" label={`Periods paid (1 period = ${periodLabel(plan.periodMonths)})`} required error={errors.periods?.message}>
          <Input
            id="subpay-periods"
            inputMode="numeric"
            aria-invalid={Boolean(errors.periods)}
            {...register("periods", {
              onChange: (e) => {
                const n = Number(e.target.value);
                // Keep the amount in step with the periods until IFALI types its own amount.
                if (!dirtyFields.amount && Number.isInteger(n) && n >= 1 && n <= MAX_PERIODS_PER_PAYMENT)
                  setValue("amount", moneyInputValue(plan.price * n));
              },
            })}
          />
        </FormField>
        <FormField
          id="subpay-amount"
          label="Amount received (GHS)"
          required
          error={errors.amount?.message}
          hint={expected !== null && amount !== null && amount !== expected ? `The plan price for this is ${formatMoney(expected)}.` : undefined}
        >
          <Input id="subpay-amount" inputMode="decimal" aria-invalid={Boolean(errors.amount)} {...register("amount")} />
        </FormField>
        <FormField id="subpay-method" label="How it was paid" required error={errors.method?.message}>
          <Select id="subpay-method" aria-invalid={Boolean(errors.method)} {...register("method")}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="subpay-ref" label="Reference" required={METHODS_NEEDING_REF.includes(method)} error={errors.reference?.message}>
          <Input id="subpay-ref" autoComplete="off" aria-invalid={Boolean(errors.reference)} {...register("reference")} />
        </FormField>
        <FormField id="subpay-date" label="Date received" required error={errors.paidOn?.message}>
          <Input id="subpay-date" type="date" max={today} aria-invalid={Boolean(errors.paidOn)} {...register("paidOn")} />
        </FormField>
      </div>
      <FormField id="subpay-note" label="Note" error={errors.note?.message}>
        <Textarea id="subpay-note" rows={2} aria-invalid={Boolean(errors.note)} {...register("note")} />
      </FormField>
      {until && (
        <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700" aria-live="polite">
          The school will be paid until <strong>{longDate.format(until)}</strong>.
        </p>
      )}
      <Actions onCancel={onDone} busy={isSubmitting} label="Record payment" />
    </form>
  );
}

export function ReverseSubscriptionPaymentButton({ paymentId, receiptNumber, backTo }: { paymentId: string; receiptNumber: string; backTo: string }) {
  return (
    <DialogButton
      label="Reverse"
      icon={<Undo2 aria-hidden className="size-4" />}
      title={`Reverse ${receiptNumber}`}
      description={`For a payment recorded by mistake. It stays in the history, marked reversed, and the end date goes back to ${longDate.format(new Date(backTo))}.`}
    >
      {(close) => <ReverseForm paymentId={paymentId} onDone={close} />}
    </DialogButton>
  );
}

function ReverseForm({ paymentId, onDone }: { paymentId: string; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReverseSubscriptionPaymentInput>({
    resolver: zodResolver(reverseSubscriptionPaymentSchema),
    defaultValues: { reason: "" },
  });
  async function onSubmit(values: ReverseSubscriptionPaymentInput) {
    const result = await reverseSubscriptionPaymentAction(paymentId, values);
    if (!result.ok) return void toast.error(applyServerErrors(result, setError, ["reason"] as const));
    toast.success("Payment reversed.");
    onDone();
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="subrev-reason" label="Reason" required error={errors.reason?.message}>
        <Textarea id="subrev-reason" rows={2} aria-invalid={Boolean(errors.reason)} {...register("reason")} />
      </FormField>
      <Actions onCancel={onDone} busy={isSubmitting} label="Reverse payment" />
    </form>
  );
}

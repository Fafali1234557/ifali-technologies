"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarPlus, Repeat, Rocket } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  DEFAULT_TRIAL_DAYS,
  changePlanSchema,
  extendSubscriptionSchema,
  startSubscriptionSchema,
  type ChangePlanInput,
  type ExtendSubscriptionInput,
  type StartSubscriptionInput,
} from "@/features/platform/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { changeSchoolPlanAction, extendSubscriptionAction, startSubscriptionAction } from "@/server/actions/platform-actions";

export type PlanOption = { id: string; label: string };

/** The plan choices, shared by the forms below and the "Add a school" form. */
export function PlanSelect({
  id,
  plans,
  error,
  ...props
}: {
  id: string;
  plans: PlanOption[];
  error?: string;
} & React.ComponentProps<"select">) {
  return (
    <Select id={id} aria-invalid={Boolean(error)} aria-describedby={describedBy(id, { error })} {...props}>
      <option value="">Choose a plan…</option>
      {plans.map((p) => (
        <option key={p.id} value={p.id}>
          {p.label}
        </option>
      ))}
    </Select>
  );
}

export function DialogButton({
  label,
  icon,
  title,
  description,
  variant,
  children,
}: {
  label: string;
  icon: ReactNode;
  title: string;
  description?: string;
  variant?: "primary" | "secondary";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant ?? "secondary"} onClick={() => setOpen(true)}>
        {icon} {label}
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title={title} description={description}>
        {children(() => setOpen(false))}
      </FormDialog>
    </>
  );
}

export function Actions({ onCancel, busy, label }: { onCancel: () => void; busy: boolean; label: string }) {
  return (
    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
      <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" loading={busy}>
        {label}
      </Button>
    </div>
  );
}

/** For a school with no subscription yet (set up before plans existed). */
export function StartSubscriptionButton({ schoolId, plans }: { schoolId: string; plans: PlanOption[] }) {
  return (
    <DialogButton
      label="Start a subscription"
      icon={<Rocket aria-hidden className="size-4" />}
      variant="primary"
      title="Start a subscription"
      description="The school gets a free trial on the plan you choose."
    >
      {(close) => <StartForm schoolId={schoolId} plans={plans} onDone={close} />}
    </DialogButton>
  );
}

function StartForm({ schoolId, plans, onDone }: { schoolId: string; plans: PlanOption[]; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<StartSubscriptionInput>({
    resolver: zodResolver(startSubscriptionSchema),
    defaultValues: { planId: "", trialDays: DEFAULT_TRIAL_DAYS },
  });
  async function onSubmit(values: StartSubscriptionInput) {
    const result = await startSubscriptionAction(schoolId, values);
    if (!result.ok) return void toast.error(applyServerErrors(result, setError, ["planId", "trialDays"] as const));
    toast.success("Subscription started.");
    onDone();
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="start-plan" label="Plan" required error={errors.planId?.message}>
        <PlanSelect id="start-plan" plans={plans} error={errors.planId?.message} {...register("planId")} />
      </FormField>
      <FormField id="start-days" label="Free trial (days)" required error={errors.trialDays?.message}>
        <Input id="start-days" inputMode="numeric" aria-invalid={Boolean(errors.trialDays)} {...register("trialDays")} />
      </FormField>
      <Actions onCancel={onDone} busy={isSubmitting} label="Start" />
    </form>
  );
}

export function ChangePlanButton({ schoolId, currentPlanId, plans }: { schoolId: string; currentPlanId: string; plans: PlanOption[] }) {
  return (
    <DialogButton
      label="Change plan"
      icon={<Repeat aria-hidden className="size-4" />}
      title="Change plan"
      description="Takes effect at once. The end date stays the same. A smaller limit never removes students; the school just can't admit more."
    >
      {(close) => <ChangePlanForm schoolId={schoolId} currentPlanId={currentPlanId} plans={plans} onDone={close} />}
    </DialogButton>
  );
}

function ChangePlanForm({
  schoolId,
  currentPlanId,
  plans,
  onDone,
}: {
  schoolId: string;
  currentPlanId: string;
  plans: PlanOption[];
  onDone: () => void;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePlanInput>({
    resolver: zodResolver(changePlanSchema),
    defaultValues: {
      planId: plans.some((p) => p.id === currentPlanId) ? currentPlanId : "",
    },
  });
  async function onSubmit(values: ChangePlanInput) {
    const result = await changeSchoolPlanAction(schoolId, values);
    if (!result.ok) return void toast.error(applyServerErrors(result, setError, ["planId"] as const));
    toast.success("Plan changed.");
    onDone();
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="change-plan" label="New plan" required error={errors.planId?.message}>
        <PlanSelect id="change-plan" plans={plans} error={errors.planId?.message} {...register("planId")} />
      </FormField>
      <Actions onCancel={onDone} busy={isSubmitting} label="Change plan" />
    </form>
  );
}

export function ExtendSubscriptionButton({ schoolId }: { schoolId: string }) {
  return (
    <DialogButton
      label="Give more days"
      icon={<CalendarPlus aria-hidden className="size-4" />}
      title="Give more days"
      description="For a longer trial or as goodwill. Counted from the end date, or from today if that has passed. Payments are recorded separately."
    >
      {(close) => <ExtendForm schoolId={schoolId} onDone={close} />}
    </DialogButton>
  );
}

function ExtendForm({ schoolId, onDone }: { schoolId: string; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ExtendSubscriptionInput>({
    resolver: zodResolver(extendSubscriptionSchema),
    defaultValues: { days: 14, reason: "" },
  });
  async function onSubmit(values: ExtendSubscriptionInput) {
    const result = await extendSubscriptionAction(schoolId, values);
    if (!result.ok) return void toast.error(applyServerErrors(result, setError, ["days", "reason"] as const));
    toast.success("Days added.");
    onDone();
  }
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="extend-days" label="Days to add" required error={errors.days?.message}>
        <Input id="extend-days" inputMode="numeric" aria-invalid={Boolean(errors.days)} {...register("days")} />
      </FormField>
      <FormField id="extend-reason" label="Reason" required error={errors.reason?.message}>
        <Textarea id="extend-reason" rows={2} aria-invalid={Boolean(errors.reason)} {...register("reason")} />
      </FormField>
      <Actions onCancel={onDone} busy={isSubmitting} label="Add days" />
    </form>
  );
}

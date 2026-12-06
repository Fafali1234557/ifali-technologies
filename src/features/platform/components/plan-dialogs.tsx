"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, Pencil, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { planSchema, type PlanInput, type PlanOutput } from "@/features/platform/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { moneyInputValue } from "@/lib/money";
import { createPlanAction, setPlanActiveAction, updatePlanAction } from "@/server/actions/platform-actions";

const FIELDS = ["name", "description", "studentLimit", "price", "periodMonths"] as const;

export type EditablePlan = {
  id: string;
  name: string;
  description: string | null;
  studentLimit: number;
  price: number;
  periodMonths: number;
};

export function AddPlanButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-4" /> Add a plan
      </Button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Add a plan" description="Schools can be put on it straight away.">
        <PlanForm onDone={() => setOpen(false)} />
      </FormDialog>
    </>
  );
}

export function PlanRowActions({ plan, isActive, schools }: { plan: EditablePlan; isActive: boolean; schools: number }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Edit ${plan.name}`}>
        <Pencil aria-hidden className="size-4" /> Edit
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Edit ${plan.name}`}
        description={schools > 0 ? `Changes apply at once to the ${schools} school${schools === 1 ? "" : "s"} on this plan.` : undefined}
      >
        <PlanForm plan={plan} onDone={() => setOpen(false)} />
      </FormDialog>
      <ConfirmDialog
        trigger={(openConfirm) => (
          <Button size="sm" variant="ghost" onClick={openConfirm}>
            {isActive ? <Archive aria-hidden className="size-4" /> : <RotateCcw aria-hidden className="size-4" />}
            {isActive ? "Stop offering" : "Offer again"}
          </Button>
        )}
        title={isActive ? `Stop offering ${plan.name}?` : `Offer ${plan.name} again?`}
        description={isActive ? "It can't be chosen for schools any more. Schools already on it keep it." : "It can be chosen for schools again."}
        confirmLabel={isActive ? "Stop offering" : "Offer again"}
        tone={isActive ? "danger" : "primary"}
        onConfirm={async () => {
          const result = await setPlanActiveAction(plan.id, !isActive);
          if (result.ok) toast.success(isActive ? `${plan.name} is no longer offered.` : `${plan.name} is offered again.`);
          else toast.error(result.error);
        }}
      />
    </div>
  );
}

function PlanForm({ plan, onDone }: { plan?: EditablePlan; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PlanInput, unknown, PlanOutput>({
    resolver: zodResolver(planSchema),
    defaultValues: plan
      ? {
          ...plan,
          description: plan.description ?? "",
          price: moneyInputValue(plan.price),
        }
      : {
          name: "",
          description: "",
          studentLimit: 200,
          price: "",
          periodMonths: 4,
        },
  });

  async function onSubmit(values: PlanOutput) {
    const result = plan ? await updatePlanAction(plan.id, values) : await createPlanAction(values);
    if (!result.ok) {
      toast.error(applyServerErrors(result, setError, FIELDS));
      return;
    }
    toast.success(plan ? "Plan saved." : "Plan added.");
    onDone();
  }

  const priceHint = "In Ghana cedis, for one billing period. 0 for free.";
  const periodHint = "E.g. 4 for one term, 12 for a year.";
  const limitHint = "Admitted students. Applications don't count.";
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="plan-name" label="Name" required error={errors.name?.message}>
        <Input
          id="plan-name"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={describedBy("plan-name", {
            error: errors.name?.message,
          })}
          {...register("name")}
        />
      </FormField>
      <div className="grid gap-5 sm:grid-cols-3">
        <FormField id="plan-limit" label="Most students" hint={limitHint} required error={errors.studentLimit?.message}>
          <Input
            id="plan-limit"
            inputMode="numeric"
            aria-invalid={Boolean(errors.studentLimit)}
            aria-describedby={describedBy("plan-limit", {
              hint: limitHint,
              error: errors.studentLimit?.message,
            })}
            {...register("studentLimit")}
          />
        </FormField>
        <FormField id="plan-price" label="Price (GHS)" hint={priceHint} required error={errors.price?.message}>
          <Input
            id="plan-price"
            inputMode="decimal"
            aria-invalid={Boolean(errors.price)}
            aria-describedby={describedBy("plan-price", {
              hint: priceHint,
              error: errors.price?.message,
            })}
            {...register("price")}
          />
        </FormField>
        <FormField id="plan-period" label="Period (months)" hint={periodHint} required error={errors.periodMonths?.message}>
          <Input
            id="plan-period"
            inputMode="numeric"
            aria-invalid={Boolean(errors.periodMonths)}
            aria-describedby={describedBy("plan-period", {
              hint: periodHint,
              error: errors.periodMonths?.message,
            })}
            {...register("periodMonths")}
          />
        </FormField>
      </div>
      <FormField id="plan-description" label="Description" error={errors.description?.message}>
        <Textarea
          id="plan-description"
          rows={2}
          aria-invalid={Boolean(errors.description)}
          aria-describedby={describedBy("plan-description", {
            error: errors.description?.message,
          })}
          {...register("description")}
        />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {plan ? "Save plan" : "Add plan"}
        </Button>
      </div>
    </form>
  );
}

"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, Pencil, Plus, RotateCcw, Tags } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField, describedBy } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { feeCategorySchema, type FeeCategoryInput } from "@/features/fees/schemas";
import { applyServerErrors } from "@/lib/form-errors";
import { createFeeCategoryAction, setFeeCategoryArchivedAction, updateFeeCategoryAction } from "@/server/actions/fees-actions";

type Category = { id: string; name: string; description: string | null; archived: boolean; usedIn: number };

/** The list of fee categories ("Tuition", "PTA dues"…), with add / rename / archive. */
export function CategoryManager({ categories, canManage }: { categories: Category[]; canManage: boolean }) {
  const toast = useToast();
  const [editing, setEditing] = useState<Category | "new" | null>(null);

  async function toggleArchive(c: Category) {
    const r = await setFeeCategoryArchivedAction(c.id, !c.archived);
    if (r.ok) toast.success(c.archived ? `${c.name} restored.` : `${c.name} archived. Existing fees keep it.`);
    else toast.error(r.error);
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Tags aria-hidden className="size-4 text-brand-500" /> Fee categories
          </span>
        }
        description="The kinds of fees you charge. Used to group fees on invoices and in reports."
        actions={
          canManage ? (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus aria-hidden className="size-4" /> Add category
            </Button>
          ) : undefined
        }
      />
      {categories.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-600">No categories yet. Start with “Tuition”.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {categories.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">
                  {c.name} {c.archived && <Badge tone="warning">Archived</Badge>}
                </p>
                {c.description && <p className="text-xs text-slate-500">{c.description}</p>}
              </div>
              <span className="text-xs text-slate-500">
                Used in {c.usedIn} {c.usedIn === 1 ? "fee" : "fees"}
              </span>
              {canManage && (
                <div className="flex gap-1">
                  {!c.archived && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>
                      <Pencil aria-hidden className="size-4" /> Rename
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => toggleArchive(c)}>
                    {c.archived ? <RotateCcw aria-hidden className="size-4" /> : <Archive aria-hidden className="size-4" />}
                    {c.archived ? "Restore" : "Archive"}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <FormDialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add fee category" : "Rename fee category"}>
        {editing !== null && (
          <CategoryForm
            category={editing === "new" ? null : editing}
            onDone={() => setEditing(null)}
          />
        )}
      </FormDialog>
    </Card>
  );
}

function CategoryForm({ category, onDone }: { category: Category | null; onDone: () => void }) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FeeCategoryInput, unknown, z.output<typeof feeCategorySchema>>({
    resolver: zodResolver(feeCategorySchema),
    defaultValues: { name: category?.name ?? "", description: category?.description ?? "" },
  });

  async function onSubmit(v: z.output<typeof feeCategorySchema>) {
    const r = category ? await updateFeeCategoryAction(category.id, v) : await createFeeCategoryAction(v);
    if (!r.ok) return void toast.error(applyServerErrors(r, setError, ["name", "description"] as const));
    toast.success(category ? "Category saved." : "Category added.");
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FormField id="cat-name" label="Name" required hint="For example Tuition, PTA dues, Feeding." error={errors.name?.message}>
        <Input
          id="cat-name"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={describedBy("cat-name", { hint: "For example", error: errors.name?.message })}
          {...register("name")}
        />
      </FormField>
      <FormField id="cat-desc" label="Description" hint="Optional." error={errors.description?.message}>
        <Input id="cat-desc" {...register("description")} />
      </FormField>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button type="button" variant="secondary" onClick={onDone} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? "Saving…" : category ? "Save" : "Add category"}
        </Button>
      </div>
    </form>
  );
}

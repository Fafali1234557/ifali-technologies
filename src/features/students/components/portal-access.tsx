"use client";

import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/form-dialog";
import { FormField } from "@/components/ui/form-field";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { setGuardianPortalAccessAction } from "@/server/actions/students-actions";

type Account = { membershipId: string; name: string; email: string; linkedGuardians: number };

/**
 * Lets a parent account see this guardian's children (invoices, receipts, class).
 * The parent must first be invited from Users & access with the Parent role.
 */
export function PortalAccessButton({
  guardianId,
  guardianName,
  guardianEmail,
  linked,
  accounts,
}: {
  guardianId: string;
  guardianName: string;
  guardianEmail: string | null;
  linked: { name: string; email: string; active: boolean } | null;
  accounts: Account[];
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const suggested = accounts.find((a) => guardianEmail && a.email.toLowerCase() === guardianEmail.toLowerCase());
  const [choice, setChoice] = useState(suggested?.membershipId ?? "");
  const [busy, setBusy] = useState(false);

  async function save(membershipId: string | null) {
    setBusy(true);
    const r = await setGuardianPortalAccessAction(guardianId, membershipId);
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(membershipId ? `${guardianName} can now see their children in the parent portal.` : `Portal access removed for ${guardianName}.`);
    setOpen(false);
  }

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <KeyRound aria-hidden className="size-4" /> Portal
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Parent portal for ${guardianName}`}
        description="A linked parent account can see this guardian's children: class, invoices, receipts and balance. Nothing else."
      >
        {open && (
          <div className="space-y-5">
            {linked ? (
              <>
                <p className="text-sm text-slate-700">
                  Linked to <span className="font-medium">{linked.name}</span> ({linked.email}){!linked.active && " — this account is suspended"}.
                </p>
                <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                  <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                    Close
                  </Button>
                  <Button variant="danger" onClick={() => save(null)} loading={busy}>
                    Remove portal access
                  </Button>
                </div>
              </>
            ) : accounts.length === 0 ? (
              <>
                <p className="text-sm text-slate-700">
                  There are no parent accounts yet.{" "}
                  <Link href="/users" className="font-medium text-brand-700 underline">
                    Invite the parent
                  </Link>{" "}
                  with the Parent role first, then come back here.
                </p>
                <div className="flex justify-end border-t border-slate-100 pt-4">
                  <Button variant="secondary" onClick={() => setOpen(false)}>
                    Close
                  </Button>
                </div>
              </>
            ) : (
              <>
                <FormField id={`portal-${guardianId}`} label="Parent account" required hint="Only accounts invited with the Parent role are listed.">
                  <Select id={`portal-${guardianId}`} value={choice} onChange={(e) => setChoice(e.target.value)}>
                    <option value="">Choose an account</option>
                    {accounts.map((a) => (
                      <option key={a.membershipId} value={a.membershipId}>
                        {a.name} ({a.email}){a.membershipId === suggested?.membershipId ? " — same email" : ""}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                  <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                    Cancel
                  </Button>
                  <Button onClick={() => save(choice)} disabled={!choice} loading={busy}>
                    Give access
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </FormDialog>
    </>
  );
}

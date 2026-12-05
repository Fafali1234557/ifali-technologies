"use client";

import { Ban, MailPlus, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import {
  reactivateMemberAction,
  resendInviteAction,
  revokeInviteAction,
  suspendMemberAction,
} from "@/server/actions/users-actions";

/** Re-send / revoke buttons for one open invitation. */
export function InvitationActions({ invitationId, email }: { invitationId: string; email: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function resend() {
    setBusy(true);
    const result = await resendInviteAction(invitationId);
    setBusy(false);
    if (!result.ok) toast.error(result.error);
    else if (result.data.emailSent) toast.success(`A new link was sent to ${email}. Older links no longer work.`);
    else toast.error("The email could not be sent. Please try again in a few minutes.");
  }

  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="ghost" loading={busy} onClick={resend} aria-label={`Re-send invitation to ${email}`}>
        <MailPlus aria-hidden className="size-4" /> Re-send
      </Button>
      <ConfirmDialog
        trigger={(open) => (
          <Button size="sm" variant="ghost" onClick={open} disabled={busy} aria-label={`Revoke invitation to ${email}`}>
            <X aria-hidden className="size-4" /> Revoke
          </Button>
        )}
        title="Revoke this invitation?"
        description={`The link sent to ${email} will stop working. You can invite them again later.`}
        confirmLabel="Revoke"
        onConfirm={async () => {
          const result = await revokeInviteAction(invitationId);
          if (result.ok) toast.success("Invitation revoked.");
          else toast.error(result.error);
        }}
      />
    </div>
  );
}

/** Suspend / reactivate for one member. */
export function MemberActions({
  membershipId,
  name,
  status,
}: {
  membershipId: string;
  name: string;
  status: "ACTIVE" | "SUSPENDED";
}) {
  const toast = useToast();
  if (status === "SUSPENDED") {
    return (
      <ConfirmDialog
        trigger={(open) => (
          <Button size="sm" variant="ghost" onClick={open}>
            <RotateCcw aria-hidden className="size-4" /> Reactivate
          </Button>
        )}
        title={`Give ${name} access again?`}
        description="They will be able to sign in to your school with their previous role."
        confirmLabel="Reactivate"
        tone="primary"
        onConfirm={async () => {
          const result = await reactivateMemberAction(membershipId);
          if (result.ok) toast.success(`${name} can access your school again.`);
          else toast.error(result.error);
        }}
      />
    );
  }
  return (
    <ConfirmDialog
      trigger={(open) => (
        <Button size="sm" variant="ghost" onClick={open}>
          <Ban aria-hidden className="size-4" /> Suspend
        </Button>
      )}
      title={`Suspend ${name}?`}
      description="They lose access to your school immediately. Their history is kept, and you can reactivate them at any time."
      confirmLabel="Suspend access"
      onConfirm={async () => {
        const result = await suspendMemberAction(membershipId);
        if (result.ok) toast.success(`${name}'s access is suspended.`);
        else toast.error(result.error);
      }}
    />
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell } from "@/components/layout/auth-shell";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ROLE_LABELS } from "@/lib/labels";
import { loadInvitationPage } from "@/server/data/invitations";
import { AcceptAsSignedInButton, AcceptInviteForm } from "./accept-invite-form";

// The secret token is in this page's address: never send it to other sites as a "referrer".
export const metadata: Metadata = { title: "Accept invitation", referrer: "no-referrer" };

export default function AcceptInvitePage({ searchParams }: PageProps<"/accept-invite">) {
  return (
    <Suspense
      fallback={
        <AuthShell title="Your invitation">
          <Skeleton className="h-64 w-full rounded-xl" />
        </AuthShell>
      }
    >
      <AcceptInvite searchParams={searchParams} />
    </Suspense>
  );
}

async function AcceptInvite({ searchParams }: { searchParams: PageProps<"/accept-invite">["searchParams"] }) {
  const { token } = await searchParams;
  const { invitation, signedInEmail } = await loadInvitationPage(token);

  if (invitation.state !== "valid") {
    const message = {
      invalid: "This invitation link is not valid. It may have been replaced by a newer email, or cancelled.",
      expired: "This invitation has expired.",
      used: "This invitation has already been used.",
    }[invitation.state];
    return (
      <AuthShell title="Invitation unavailable">
        <Alert tone="warning">{message} Ask your school administrator to send a new invitation if you still need access.</Alert>
        <Link href="/sign-in" className={buttonClasses({ variant: "secondary", className: "w-full" })}>
          Go to sign in
        </Link>
      </AuthShell>
    );
  }

  const role = ROLE_LABELS[invitation.role].toLowerCase();
  const description = (
    <>
      You&apos;ve been invited to join <strong className="text-slate-900">{invitation.schoolName}</strong> as {role}.
    </>
  );
  const tokenString = String(token);

  if (!invitation.accountExists) {
    return (
      <AuthShell title="Create your account" description={description}>
        <AcceptInviteForm token={tokenString} email={invitation.email} />
      </AuthShell>
    );
  }

  if (signedInEmail === invitation.email) {
    return (
      <AuthShell title="Accept invitation" description={description}>
        <p className="text-sm text-slate-600">
          You&apos;re signed in as <strong>{invitation.email}</strong>. Accepting adds {invitation.schoolName} to your account.
        </p>
        <AcceptAsSignedInButton token={tokenString} />
      </AuthShell>
    );
  }

  const next = `/accept-invite?token=${encodeURIComponent(tokenString)}`;
  return (
    <AuthShell title="Sign in to accept" description={description}>
      <p className="text-sm text-slate-600">
        You already have an IFALI SMS account. Sign in as <strong>{invitation.email}</strong> to accept this invitation.
      </p>
      {signedInEmail && (
        <Alert tone="info">You are currently signed in as {signedInEmail}. Sign out first, then sign in with the invited email.</Alert>
      )}
      <Link href={`/sign-in?next=${encodeURIComponent(next)}`} className={buttonClasses({ className: "w-full" })}>
        Sign in
      </Link>
    </AuthShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell } from "@/components/layout/auth-shell";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ResetPasswordForm } from "./reset-password-form";

// The secret token is in this page's address: never send it to other sites as a "referrer".
export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <AuthShell
      title="Choose a new password"
      footer={
        <Link href="/sign-in" className="font-medium text-brand-600 hover:underline">
          Back to sign in
        </Link>
      }
    >
      <Suspense fallback={<Skeleton className="h-56 w-full rounded-xl" />}>
        <ResetBody searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function ResetBody({ searchParams }: { searchParams: PageProps<"/reset-password">["searchParams"] }) {
  const { token, error } = await searchParams;
  if (error || typeof token !== "string" || token.length < 10 || token.length > 200) {
    return (
      <Alert tone="danger" title="This link can't be used">
        It may have expired or already been used.{" "}
        <Link href="/forgot-password" className="font-medium underline">
          Request a new link
        </Link>
        .
      </Alert>
    );
  }
  return <ResetPasswordForm token={token} />;
}

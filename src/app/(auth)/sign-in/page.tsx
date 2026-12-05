import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell } from "@/components/layout/auth-shell";
import { safeNextPath } from "@/lib/safe-redirect";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthShell
      title="Sign in to your school"
      description="Use the email address your school registered for you."
      footer={<>Don&apos;t have an account? Your school administrator can invite you.</>}
    >
      <Suspense fallback={<SignInForm next="/dashboard" />}>
        <SignInWithNext searchParams={searchParams} />
      </Suspense>
      <p className="text-sm">
        <Link href="/forgot-password" className="font-medium text-brand-600 hover:underline">
          Forgot your password?
        </Link>
      </p>
    </AuthShell>
  );
}

async function SignInWithNext({ searchParams }: { searchParams: PageProps<"/sign-in">["searchParams"] }) {
  const { next } = await searchParams;
  return <SignInForm next={safeNextPath(next)} />;
}

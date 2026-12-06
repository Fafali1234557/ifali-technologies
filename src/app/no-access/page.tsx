import type { Metadata } from "next";
import { SignOutButton } from "@/components/auth/sign-out-button";

export const metadata: Metadata = { title: "No school access" };

export default function NoAccessPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <div className="w-full max-w-md space-y-4">
        <h1 className="font-display text-2xl font-bold tracking-tight">No active school access</h1>
        <p className="text-sm text-slate-600">
          You are signed in, but your account is not linked to an active school, your access has
          been suspended, or your school&apos;s subscription has ended. Please contact your school
          administrator.
        </p>
        <SignOutButton />
      </div>
    </main>
  );
}

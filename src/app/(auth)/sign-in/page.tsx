import type { Metadata } from "next";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-navy-900 p-12 text-white lg:flex">
        <p className="font-display text-lg font-bold tracking-tight">
          IFALI <span className="text-cyan-accent">SMS</span>
        </p>
        <div className="max-w-md space-y-4">
          <h1 className="font-display text-4xl font-bold leading-tight tracking-tight">
            School management, kept secure and simple.
          </h1>
          <p className="text-slate-300">
            Admissions, classes, fees and payments for your school, in one place.
          </p>
        </div>
        <p className="text-sm text-slate-400">IFALI Technologies</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm space-y-8">
          <div className="space-y-2">
            <p className="font-display text-lg font-bold tracking-tight lg:hidden">
              IFALI <span className="text-brand-500">SMS</span>
            </p>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Sign in to your school
            </h2>
            <p className="text-sm text-slate-600">
              Use the email address your school registered for you.
            </p>
          </div>
          <SignInForm />
          <p className="text-xs text-slate-500">
            Don&apos;t have an account? Your school administrator can invite you.
          </p>
        </div>
      </section>
    </main>
  );
}

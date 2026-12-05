import type { ReactNode } from "react";

/** The two-column frame for public pages: sign-in, invitations and password reset. */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-navy-900 p-12 text-white lg:flex">
        <p className="font-display text-lg font-bold tracking-tight">
          IFALI <span className="text-cyan-accent">SMS</span>
        </p>
        <div className="max-w-md space-y-4">
          <p className="font-display text-4xl font-bold leading-tight tracking-tight">
            School management, kept secure and simple.
          </p>
          <p className="text-slate-300">Admissions, classes, fees and payments for your school, in one place.</p>
        </div>
        <p className="text-sm text-slate-400">IFALI Technologies</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm space-y-8">
          <div className="space-y-2">
            <p className="font-display text-lg font-bold tracking-tight lg:hidden">
              IFALI <span className="text-brand-500">SMS</span>
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
            {description && <div className="text-sm text-slate-600">{description}</div>}
          </div>
          {children}
          {footer && <div className="text-xs text-slate-500">{footer}</div>}
        </div>
      </section>
    </main>
  );
}

import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { BrandColorsForm, LogoUploader } from "@/features/settings/components/branding-form";
import { PreferencesForm } from "@/features/settings/components/preferences-form";
import { ProfileForm } from "@/features/settings/components/profile-form";
import { loadSchoolSettings, timeZoneOptions } from "@/server/data/settings";
import { loadSchoolPlanSummary } from "@/server/data/shell";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "School settings" };

export default function SchoolSettingsPage() {
  return <GuardedPage page="/settings">{(ctx) => <Settings ctx={ctx} />}</GuardedPage>;
}

async function Settings({ ctx }: { ctx: TenantContext }) {
  const [s, plan] = [await loadSchoolSettings(ctx), await loadSchoolPlanSummary(ctx)];

  return (
    <div className="space-y-6">
      <PageHeader
        title="School settings"
        description="Your school's details, look and preferences. Changes are recorded in the audit log."
        actions={
          <Link href="/academic-calendar" className={buttonClasses({ variant: "secondary" })}>
            <CalendarDays aria-hidden className="size-4" /> Academic calendar
          </Link>
        }
      />

      <Card>
        <CardHeader title="School profile" description="Contact details used across the system and on documents." />
        <CardBody>
          <ProfileForm
            initial={{
              name: s.name,
              address: s.address ?? "",
              phone: s.phone ?? "",
              email: s.email ?? "",
              description: s.description ?? "",
            }}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Branding" description="Your logo and colours appear in the menu and top bar for everyone in your school." />
        <CardBody className="space-y-6">
          <LogoUploader schoolName={s.name} logoVersion={s.logoVersion} />
          <hr className="border-slate-100" />
          <BrandColorsForm initial={{ primaryColor: s.primaryColor ?? "", secondaryColor: s.secondaryColor ?? "" }} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Preferences" description="How money, dates and times are shown." />
        <CardBody>
          <PreferencesForm
            initial={{ currency: s.currency as "GHS", dateFormat: s.dateFormat as "dd/MM/yyyy", timeZone: s.timeZone }}
            timeZones={timeZoneOptions()}
          />
        </CardBody>
      </Card>

      {plan && (
        <Card>
          <CardHeader title="Your IFALI SMS plan" description="Set by IFALI. To change plan or renew, contact IFALI." />
          <CardBody>
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Plan</dt>
                <dd className="font-medium text-slate-900">
                  {plan.planName} {plan.isTrial && <span className="text-slate-500">(free trial)</span>}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Current students</dt>
                <dd className="font-medium text-slate-900">
                  {plan.currentStudents.toLocaleString("en-US")} of {plan.studentLimit.toLocaleString("en-US")}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">{plan.status.state === "GRACE" ? "Ended on" : "Full use until"}</dt>
                <dd className="font-medium text-slate-900">{plan.endsOn}</dd>
              </div>
            </dl>
            <p className="mt-4 text-xs text-slate-500">
              After the end date the school is read-only for 14 days (everything can be viewed, nothing changed), then nobody can sign in until it is
              renewed. Nothing is ever deleted. Applications don&apos;t count towards the student limit; admitted students do.
            </p>
            {plan.payments.length > 0 && (
              <div className="mt-6">
                <h3 className="text-sm font-semibold text-slate-900">Payments to IFALI</h3>
                <ul className="mt-2 divide-y divide-slate-100 text-sm">
                  {plan.payments.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                      <span>
                        <span className="font-medium text-slate-900">{p.receiptNumber}</span>
                        <span className="text-slate-600">
                          {" "}
                          · {formatCalendarDate(p.paidOn, s.dateFormat)} · {PAYMENT_METHOD_LABELS[p.method]} · {p.planName} × {p.periods}
                        </span>
                        {p.reversed && <span className="ml-2 text-xs text-slate-500">(reversed by IFALI)</span>}
                      </span>
                      <span className={p.reversed ? "text-slate-400 line-through" : "font-medium text-slate-900"}>{formatMoney(p.amount, p.currency)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

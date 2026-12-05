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
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "School settings" };

export default function SchoolSettingsPage() {
  return <GuardedPage page="/settings">{(ctx) => <Settings ctx={ctx} />}</GuardedPage>;
}

async function Settings({ ctx }: { ctx: TenantContext }) {
  const s = await loadSchoolSettings(ctx);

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
    </div>
  );
}

import type { Metadata } from "next";
import { GuardedPage } from "@/components/layout/guarded-page";
import { PageHeader } from "@/components/ui/page-header";
import { AcademicCalendarView } from "@/features/settings/components/academic-calendar-view";
import { loadAcademicCalendar } from "@/server/data/settings";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Academic calendar" };

export default function AcademicCalendarPage() {
  return <GuardedPage page="/academic-calendar">{(ctx) => <Calendar ctx={ctx} />}</GuardedPage>;
}

async function Calendar({ ctx }: { ctx: TenantContext }) {
  const { years, dateFormat } = await loadAcademicCalendar(ctx);
  // Hiding the buttons is only for convenience: every action checks "academic.manage" again on the server.
  const canManage = can(ctx, "academic.manage");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic calendar"
        description={
          canManage
            ? "Your school's academic years and terms. Mark the year and term you are in now as current."
            : "Your school's academic years and terms."
        }
      />
      <AcademicCalendarView years={years} canManage={canManage} dateFormat={dateFormat} />
    </div>
  );
}

import { AlertTriangle, GraduationCap, Plus, School, Users, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { GuardedPage } from "@/components/layout/guarded-page";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { ChildCards } from "@/features/parent/components/child-cards";
import { PAYMENT_METHOD_LABELS } from "@/features/payments/labels";
import { formatCalendarDate } from "@/lib/dates";
import { ROLE_LABELS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { loadAdminDashboard, loadFinanceDashboard, loadParentDashboard, loadTeacherDashboard } from "@/server/data/dashboards";
import { loadMoneyDisplay } from "@/server/data/fees";
import { getShellData } from "@/server/data/shell";
import { can } from "@/server/permissions/guard";
import type { MoneySummary } from "@/server/services/dashboards";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  // The school and role come from the server-side session. Nothing from the URL.
  return <GuardedPage page="/dashboard">{(ctx) => <Dashboard ctx={ctx} />}</GuardedPage>;
}

async function Dashboard({ ctx }: { ctx: TenantContext }) {
  // The name comes from the app frame's lookup, already made once for this request.
  const { user } = await getShellData();
  return (
    <div className="space-y-6">
      <PageHeader title={`Welcome, ${user.name}`} description={`${ctx.school.name} · ${ROLE_LABELS[ctx.role]}`} />
      {can(ctx, "dashboard.admin") && <AdminView ctx={ctx} />}
      {can(ctx, "dashboard.finance") && <FinanceView ctx={ctx} />}
      {can(ctx, "dashboard.teacher") && <TeacherView ctx={ctx} />}
      {can(ctx, "dashboard.parent") && <ParentView ctx={ctx} />}
    </div>
  );
}

// ── Building blocks ─────────────────────────────────────────────

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Stat({ label, value, note, href, tone }: { label: string; value: ReactNode; note?: ReactNode; href?: string; tone?: "warning" }) {
  const body = (
    <Card className={`h-full p-5 ${href ? "transition hover:border-brand-300" : ""}`}>
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className={`mt-1 font-display text-2xl font-bold tabular-nums ${tone === "warning" ? "text-red-700" : "text-slate-900"}`}>{value}</dd>
      {note && <dd className="mt-1 text-xs text-slate-500">{note}</dd>}
    </Card>
  );
  return <div>{href ? <Link href={href}>{body}</Link> : body}</div>;
}

function PeriodLine({ period }: { period: { yearName: string; termName: string | null } | null }) {
  return (
    <p className="text-sm text-slate-600">
      {period ? (
        <>
          Current academic year: <span className="font-medium text-slate-900">{period.yearName}</span>
          {period.termName && (
            <>
              {" "}
              · <span className="font-medium text-slate-900">{period.termName}</span>
            </>
          )}
        </>
      ) : (
        "No current academic year is set."
      )}
    </p>
  );
}

function MoneyStats({ money }: { money: MoneySummary }) {
  const m = (n: number) => formatMoney(n, money.currency);
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {money.collectedToday !== null && <Stat label="Received today" value={m(money.collectedToday)} href="/payments?period=today" />}
      {money.collectedThisMonth !== null && (
        <Stat
          label="Received this month"
          value={m(money.collectedThisMonth)}
          note={`${money.paymentsThisMonth} ${money.paymentsThisMonth === 1 ? "payment" : "payments"}`}
          href="/payments"
        />
      )}
      <Stat label="Still owed" value={m(money.outstanding)} note={`${money.openInvoices} unpaid ${money.openInvoices === 1 ? "invoice" : "invoices"}`} href="/invoices" />
      <Stat
        label="Overdue"
        value={m(money.overdue)}
        note={`${money.overdueInvoices} ${money.overdueInvoices === 1 ? "invoice" : "invoices"} past the due date`}
        href="/invoices?filter=overdue"
        tone={money.overdue > 0 ? "warning" : undefined}
      />
    </dl>
  );
}

function Section({ icon: Icon, title, children }: { icon: typeof Users; title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900">
        <Icon aria-hidden className="size-4 text-brand-500" /> {title}
      </h2>
      {children}
    </section>
  );
}

// ── School admin ────────────────────────────────────────────────

async function AdminView({ ctx }: { ctx: TenantContext }) {
  const d = await loadAdminDashboard(ctx);
  const todo: { text: string; href: string }[] = [];
  if (!d.period) todo.push({ text: "Set the current academic year", href: "/academic-calendar" });
  if (d.students.pending > 0) todo.push({ text: `${d.students.pending} admission ${d.students.pending === 1 ? "application is" : "applications are"} waiting for a decision`, href: "/admissions" });
  if (d.students.unplaced > 0) todo.push({ text: `${d.students.unplaced} admitted ${d.students.unplaced === 1 ? "student is" : "students are"} not in a class yet`, href: "/students" });
  if (d.classes && d.classes.withoutClassTeacher > 0)
    todo.push({ text: `${d.classes.withoutClassTeacher} ${d.classes.withoutClassTeacher === 1 ? "class has" : "classes have"} no class teacher`, href: "/classes" });

  return (
    <>
      <PeriodLine period={d.period} />
      {todo.length > 0 && (
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <AlertTriangle aria-hidden className="size-4 text-amber-600" /> Needs attention
              </span>
            }
          />
          <ul className="divide-y divide-slate-100">
            {todo.map((t) => (
              <li key={t.text}>
                <Link href={t.href} className="block px-5 py-3 text-sm text-slate-800 hover:bg-slate-50 hover:text-brand-700">
                  {t.text} →
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Section icon={GraduationCap} title="Students and classes">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Current students" value={d.students.admitted} href="/students" />
          <Stat label="Applications waiting" value={d.students.pending} href="/admissions" />
          <Stat label="Classes this year" value={d.classes?.current ?? "—"} href="/classes" />
          <Stat label="Teachers" value={d.staff.teachers} note={`${plural(d.staff.accountants, "accountant")} · ${plural(d.staff.parents, "parent account")}`} href="/users" />
        </dl>
      </Section>
      {d.money && (
        <Section icon={Wallet} title="Fees">
          <MoneyStats money={d.money} />
        </Section>
      )}
    </>
  );
}

// ── Accountant ──────────────────────────────────────────────────

async function FinanceView({ ctx }: { ctx: TenantContext }) {
  const [d, { dateFormat }] = await Promise.all([loadFinanceDashboard(ctx), loadMoneyDisplay(ctx)]);
  const m = (n: number) => formatMoney(n, d.money.currency);
  const date = (iso: string) => formatCalendarDate(iso, dateFormat);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodLine period={d.period} />
        {can(ctx, "payments.record") && (
          <Link href="/payments/new" className={buttonClasses()}>
            <Plus aria-hidden className="size-4" /> Record payment
          </Link>
        )}
      </div>
      <MoneyStats money={d.money} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Recent payments" actions={<Link href="/payments" className="text-sm font-medium text-brand-700 hover:underline">All payments</Link>} />
          {d.recentPayments.length === 0 ? (
            <CardBody>
              <p className="text-sm text-slate-600">No payments recorded yet.</p>
            </CardBody>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.recentPayments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span>
                    <Link href={`/payments/${p.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                      {p.studentName}
                    </Link>
                    <span className="block text-xs text-slate-500">
                      {p.receiptNumber} · {date(p.paidOn)} · {PAYMENT_METHOD_LABELS[p.method]}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums text-slate-900">{m(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader
            title="Most overdue"
            actions={<Link href="/invoices?filter=overdue" className="text-sm font-medium text-brand-700 hover:underline">All overdue</Link>}
          />
          {d.mostOverdue.length === 0 ? (
            <CardBody>
              <p className="text-sm text-slate-600">Nothing overdue. 🎉</p>
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <THead>
                  <TR>
                    <TH>Student</TH>
                    <TH>Due</TH>
                    <TH className="text-right">Owed</TH>
                  </TR>
                </THead>
                <TBody>
                  {d.mostOverdue.map((i) => (
                    <TR key={i.id}>
                      <TD>
                        <Link href={`/students/${i.studentId}`} className="text-sm font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {i.studentName}
                        </Link>
                        <Link href={`/invoices/${i.id}`} className="block font-mono text-xs text-slate-500 hover:underline">
                          {i.invoiceNumber}
                        </Link>
                      </TD>
                      <TD className="text-sm whitespace-nowrap text-red-700">{date(i.dueDate)}</TD>
                      <TD className="text-right text-sm font-medium tabular-nums text-slate-900">{m(i.balance)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </Card>
      </div>
      {d.byMethod.length > 0 && (
        <Card>
          <CardHeader title="This month by payment method" />
          <ul className="divide-y divide-slate-100">
            {d.byMethod.map((b) => (
              <li key={b.method} className="flex justify-between gap-3 px-5 py-3 text-sm">
                <span className="text-slate-700">
                  {PAYMENT_METHOD_LABELS[b.method]} <span className="text-xs text-slate-500">({b.count})</span>
                </span>
                <span className="font-medium tabular-nums text-slate-900">{m(b.amount)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

// ── Teacher ─────────────────────────────────────────────────────

async function TeacherView({ ctx }: { ctx: TenantContext }) {
  const d = await loadTeacherDashboard(ctx);
  return (
    <>
      <PeriodLine period={d.period} />
      <Section icon={School} title={`My classes · ${d.totalStudents} ${d.totalStudents === 1 ? "student" : "students"}`}>
        {d.classes.length === 0 ? (
          <Card>
            <CardBody>
              <EmptyState icon={School} title="No classes yet" description="Your classes appear here once the school assigns you to them." />
            </CardBody>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {d.classes.map((c) => (
              <li key={c.id}>
                <Link href={`/classes/${c.id}`}>
                  <Card className="h-full p-5 transition hover:border-brand-300">
                    <p className="font-semibold text-slate-900">{c.name}</p>
                    <p className="text-xs text-slate-500">
                      {c.yearName}
                      {c.isClassTeacher ? " · ★ You are the class teacher" : ""}
                    </p>
                    <p className="mt-3 font-display text-2xl font-bold tabular-nums text-slate-900">{c.students}</p>
                    <p className="text-xs text-slate-500">{c.students === 1 ? "student" : "students"}</p>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

// ── Parent ──────────────────────────────────────────────────────

async function ParentView({ ctx }: { ctx: TenantContext }) {
  const { children, currency } = await loadParentDashboard(ctx);
  const owed = children.reduce((s, c) => s + (c.balance ?? 0), 0);
  const seesFees = children.some((c) => c.balance !== null);
  return (
    <>
      {seesFees && children.length > 0 && (
        <dl className="grid gap-4 sm:grid-cols-2">
          <Stat label="Fees still to pay" value={owed > 0 ? formatMoney(owed, currency) : "Nothing owed"} href="/my-fees" tone={owed > 0 ? "warning" : undefined} />
          <Stat label="Children" value={children.length} href="/children" />
        </dl>
      )}
      <Section icon={Users} title="My children">
        {children.length === 0 ? (
          <Card>
            <CardBody>
              <EmptyState
                icon={GraduationCap}
                title="No children linked yet"
                description="Ask the school office to link your account to your child's record."
              />
            </CardBody>
          </Card>
        ) : (
          <ChildCards items={children} currency={currency} />
        )}
      </Section>
    </>
  );
}

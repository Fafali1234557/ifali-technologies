import { ArrowLeft, History, Plus, Receipt, School, Users, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { InvoiceTable } from "@/features/invoices/components/invoice-table";
import { PaymentTable } from "@/features/payments/components/payment-table";
import { AddGuardianButton, GuardianRowActions } from "@/features/students/components/guardian-actions";
import { PortalAccessButton } from "@/features/students/components/portal-access";
import { EditStudentButton, PlaceStudentButton, StatusActions } from "@/features/students/components/student-actions";
import { ADMISSION_STATUS_LABELS, ADMISSION_STATUS_TONES, ENROLLMENT_STATUS_LABELS, GENDER_LABELS } from "@/features/students/labels";
import { formatCalendarDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { loadStudentAccount } from "@/server/data/fees";
import { loadStudentPayments } from "@/server/data/payments";
import { loadDateFormat, loadParentAccounts, loadStudentDetail } from "@/server/data/students";
import { NotFoundError } from "@/server/errors";
import { can } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Student" };

export default function StudentPage({ params }: PageProps<"/students/[studentId]">) {
  return <GuardedPage page="/students">{async (ctx) => <StudentDetail ctx={ctx} studentId={(await params).studentId} />}</GuardedPage>;
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500 uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children ?? <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

async function StudentDetail({ ctx, studentId }: { ctx: TenantContext; studentId: string }) {
  let data: Awaited<ReturnType<typeof loadStudentDetail>>;
  try {
    data = await loadStudentDetail(ctx, studentId);
  } catch (error) {
    // Another school's student, one outside a teacher's classes, or a made-up id: all look the same.
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const { student: s, classes } = data;
  const [dateFormat, account, payments, parentAccounts] = await Promise.all([
    loadDateFormat(ctx),
    loadStudentAccount(ctx, s.id),
    loadStudentPayments(ctx, s.id),
    loadParentAccounts(ctx),
  ]);
  const canPay = can(ctx, "payments.record") && (account?.balance ?? 0) > 0;
  const canInvoice = can(ctx, "invoices.manage") && s.status === "ADMITTED";
  const fmt = (iso: string) => formatCalendarDate(iso, dateFormat);

  return (
    <div className="space-y-6">
      <Link href="/students" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-brand-700">
        <ArrowLeft aria-hidden className="size-4" /> Students
      </Link>
      <PageHeader
        title={s.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{s.admissionNumber}</span>
            <Badge tone={ADMISSION_STATUS_TONES[s.status]}>{ADMISSION_STATUS_LABELS[s.status]}</Badge>
          </span>
        }
        actions={
          s.canManage ? (
            <div className="flex flex-wrap gap-2">
              <StatusActions studentId={s.id} name={s.name} allowed={s.allowedStatusChanges} classes={classes} />
              <EditStudentButton
                studentId={s.id}
                initial={{
                  firstName: s.firstName,
                  middleName: s.middleName ?? "",
                  lastName: s.lastName,
                  dateOfBirth: s.dateOfBirth,
                  gender: s.gender ?? "",
                  address: s.address ?? "",
                  previousSchool: s.previousSchool ?? "",
                  admissionDate: s.admissionDate,
                }}
              />
            </div>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Details" />
          <CardBody>
            <dl className="grid grid-cols-2 gap-4">
              <Detail label="Date of birth">{fmt(s.dateOfBirth)}</Detail>
              <Detail label="Gender">{s.gender ? GENDER_LABELS[s.gender] : null}</Detail>
              <Detail label="Admission date">{fmt(s.admissionDate)}</Detail>
              <Detail label="Previous school">{s.previousSchool}</Detail>
              <div className="col-span-2">
                <Detail label="Home address">{s.address}</Detail>
              </div>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <School aria-hidden className="size-4 text-brand-500" /> Class
              </span>
            }
            actions={
              s.canManage && s.status === "ADMITTED" ? (
                <PlaceStudentButton studentId={s.id} classes={classes} currentClassId={s.currentClass?.id ?? null} />
              ) : undefined
            }
          />
          <CardBody>
            {s.currentClass ? (
              <p className="text-sm">
                <Link href={`/classes/${s.currentClass.id}`} className="font-semibold text-slate-900 hover:text-brand-700 hover:underline">
                  {s.currentClass.name}
                </Link>{" "}
                <span className="text-slate-500">· {s.currentClass.yearName}</span>
              </p>
            ) : (
              <p className="text-sm text-slate-600">
                {s.status === "ADMITTED"
                  ? "Not placed in a class yet."
                  : s.status === "PENDING"
                    ? "Admit the student to place them in a class."
                    : "Not in a class."}
              </p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <History aria-hidden className="size-4 text-brand-500" /> Class history
              </span>
            }
          />
          {s.enrollments.length === 0 ? (
            <CardBody>
              <p className="text-sm text-slate-600">No class placements yet.</p>
            </CardBody>
          ) : (
            <ul className="divide-y divide-slate-100">
              {s.enrollments.map((e) => (
                <li key={e.id} className="px-5 py-3 text-sm">
                  <p className="font-medium text-slate-900">
                    {e.className} <span className="font-normal text-slate-500">· {e.yearName}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {fmt(e.startDate)} – {e.endDate ? fmt(e.endDate) : "now"} · {ENROLLMENT_STATUS_LABELS[e.status]}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Users aria-hidden className="size-4 text-brand-500" /> Parents and guardians
            </span>
          }
          actions={s.canManage ? <AddGuardianButton studentId={s.id} /> : undefined}
        />
        <div className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Relationship</TH>
                <TH>Contact</TH>
                <TH>Role</TH>
                {s.canManage && (
                  <TH className="text-right">
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </TR>
            </THead>
            <TBody>
              {s.guardians.map((g) => (
                <TR key={g.linkId}>
                  <TD>
                    <p className="font-medium text-slate-900">{g.fullName}</p>
                    {g.occupation && <p className="text-xs text-slate-500">{g.occupation}</p>}
                    {g.otherChildren.length > 0 && (
                      <p className="text-xs text-slate-500">
                        Also guardian of{" "}
                        {g.otherChildren.map((c, i) => (
                          <span key={c.id}>
                            {i > 0 && ", "}
                            <Link href={`/students/${c.id}`} className="underline hover:text-brand-700">
                              {c.name}
                            </Link>
                          </span>
                        ))}
                      </p>
                    )}
                  </TD>
                  <TD className="text-sm text-slate-600">{g.relationship}</TD>
                  <TD className="text-sm text-slate-600">
                    <a href={`tel:${g.phone.replace(/[^\d+]/g, "")}`} className="block hover:text-brand-700">
                      {g.phone}
                    </a>
                    {g.email && <span className="block text-xs text-slate-500">{g.email}</span>}
                  </TD>
                  <TD>
                    <span className="flex flex-wrap gap-1.5">
                      {g.isPrimaryContact && <Badge tone="brand">Primary</Badge>}
                      {g.isEmergencyContact && <Badge tone="warning">Emergency</Badge>}
                      {g.portalAccount && <Badge tone="success">Portal access</Badge>}
                    </span>
                  </TD>
                  {s.canManage && (
                    <TD>
                      <div className="flex justify-end">
                        <PortalAccessButton
                          guardianId={g.guardianId}
                          guardianName={g.fullName}
                          guardianEmail={g.email}
                          linked={g.portalAccount}
                          accounts={parentAccounts}
                        />
                        <GuardianRowActions guardian={g} canRemove={s.guardians.length > 1} />
                      </div>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </Card>

      {account && (
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Receipt aria-hidden className="size-4 text-brand-500" /> Fees
              </span>
            }
            description={
              account.invoices.length === 0
                ? "No invoices yet."
                : `Billed ${formatMoney(account.billed, account.currency)} · Paid ${formatMoney(account.paid, account.currency)} · Balance ${formatMoney(account.balance, account.currency)}`
            }
            actions={
              canInvoice || canPay ? (
                <div className="flex flex-wrap gap-2">
                  {canPay && (
                    <Link href={`/payments/new?student=${s.id}`} className={buttonClasses({ size: "sm" })}>
                      <Wallet aria-hidden className="size-4" /> Record payment
                    </Link>
                  )}
                  {canInvoice && (
                    <Link href={`/invoices/new?student=${s.id}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                      <Plus aria-hidden className="size-4" /> New invoice
                    </Link>
                  )}
                </div>
              ) : undefined
            }
          />
          {account.invoices.length > 0 && <InvoiceTable invoices={account.invoices} dateFormat={dateFormat} showStudent={false} />}
        </Card>
      )}

      {payments && payments.length > 0 && (
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Wallet aria-hidden className="size-4 text-brand-500" /> Payments
              </span>
            }
            description={`${payments.length} ${payments.length === 1 ? "receipt" : "receipts"}`}
          />
          <PaymentTable payments={payments} dateFormat={dateFormat} showStudent={false} />
        </Card>
      )}
    </div>
  );
}

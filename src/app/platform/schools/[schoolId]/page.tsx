import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/guarded-page";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { AUDIT_ACTION_LABELS } from "@/features/audit/labels";
import { ResendAdminInviteButton, SchoolStatusActions } from "@/features/platform/components/school-actions";
import { SCHOOL_STATUS_LABELS, SUBSCRIPTION_TONES, planOptionLabel, platformDate } from "@/features/platform/labels";
import {
  ChangePlanButton,
  ExtendSubscriptionButton,
  StartSubscriptionButton,
  type PlanOption,
} from "@/features/platform/components/subscription-dialogs";
import { SUBSCRIPTION_STATE_LABELS } from "@/lib/subscription";
import { formatInstant } from "@/lib/dates";
import type { AuditAction } from "@/server/audit/audit";
import { loadPlatformPayments, loadPlatformPlans, loadPlatformSchool } from "@/server/data/platform";
import type { PlatformSchoolDetail } from "@/server/services/platform";
import { todayIn } from "@/server/services/sequences";
import { SubscriptionPaymentsTable } from "@/features/platform/components/subscription-payments-table";
import { RecordSubscriptionPaymentButton } from "@/features/platform/components/subscription-payment-dialogs";

export const metadata: Metadata = { title: "School · IFALI platform" };

export default function PlatformSchoolPage({ params }: PageProps<"/platform/schools/[schoolId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SchoolDetail params={params} />
    </Suspense>
  );
}

async function SchoolDetail({ params }: { params: Promise<{ schoolId: string }> }) {
  const school = await loadPlatformSchool((await params).schoolId);
  const payments = await loadPlatformPayments(school.id);
  const plans = (await loadPlatformPlans()).filter((p) => p.isActive).map((p) => ({ id: p.id, label: planOptionLabel(p) }));
  const status = SCHOOL_STATUS_LABELS[school.status] ?? {
    label: school.status,
    tone: "neutral" as const,
  };
  const actionLabel = (a: string) => AUDIT_ACTION_LABELS[a as AuditAction] ?? a;

  return (
    <div className="space-y-6">
      <Link href="/platform" className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft aria-hidden className="size-4" /> All schools
      </Link>
      <PageHeader
        title={school.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span>Added {platformDate.format(new Date(school.createdAt))}</span>
          </span>
        }
        actions={<SchoolStatusActions schoolId={school.id} name={school.name} status={school.status} />}
      />

      {school.status === "SUSPENDED" && (
        <Alert tone="warning" title="This school is suspended">
          Nobody at this school can sign in, and its invitation links don&apos;t work. All its data is kept.
        </Alert>
      )}

      <SubscriptionCard school={school} plans={plans} />

      {school.subscription && (
        <Card>
          <CardHeader
            title="Payments to IFALI"
            description="Recorded by IFALI staff. Each payment moves the end date forward. A mistake is reversed, never deleted; only the latest payment can be reversed."
          />
          <SubscriptionPaymentsTable payments={payments} reversibleId={payments.find((p) => !p.reversed)?.id ?? null} />
        </Card>
      )}

      <Card>
        <CardHeader title="School admins" description="The people who run this school in IFALI SMS." />
        {school.admins.length === 0 ? (
          <CardBody>
            <p className="text-sm text-slate-600">Nobody has joined as school admin yet.</p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Email</TH>
                  <TH>Access</TH>
                </TR>
              </THead>
              <TBody>
                {school.admins.map((a) => (
                  <TR key={a.email}>
                    <TD className="font-medium text-slate-900">{a.name}</TD>
                    <TD>{a.email}</TD>
                    <TD>
                      {a.status === "ACTIVE" ? (
                        <Badge tone="success">Active</Badge>
                      ) : (
                        <Badge tone="danger">{a.status === "SUSPENDED" ? "Suspended" : "Not active"}</Badge>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
      </Card>

      {school.adminInvitations.length > 0 && (
        <Card>
          <CardHeader title="Open admin invitations" description="Invited, but not joined yet. Re-sending gives a fresh 7-day link." />
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Email</TH>
                  <TH>Link</TH>
                  <TH className="text-right">
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {school.adminInvitations.map((i) => (
                  <TR key={i.id}>
                    <TD>{i.email}</TD>
                    <TD>
                      {i.expired ? (
                        <Badge tone="warning">Expired</Badge>
                      ) : (
                        <span className="text-slate-600">Valid until {platformDate.format(new Date(i.expiresAt))}</span>
                      )}
                    </TD>
                    <TD className="text-right">{school.status === "ACTIVE" && <ResendAdminInviteButton invitationId={i.id} email={i.email} />}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="History" description="What IFALI has done to this school." />
        <CardBody>
          {school.history.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing yet.</p>
          ) : (
            <ul className="space-y-3">
              {school.history.map((h, n) => (
                <li key={n} className="text-sm">
                  <p className="font-medium text-slate-900">{actionLabel(h.action)}</p>
                  <p className="text-slate-600">
                    {formatInstant(new Date(h.at), "Africa/Accra", "dd/MM/yyyy")}
                    {h.by && ` · ${h.by}`}
                  </p>
                  {h.note && <p className="text-slate-600">{h.note}</p>}
                  {h.reason && <p className="text-slate-600">Reason: {h.reason}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function SubscriptionCard({ school, plans }: { school: PlatformSchoolDetail; plans: PlanOption[] }) {
  const sub = school.subscription;
  const day = (iso: string) => platformDate.format(new Date(iso));
  if (!sub) {
    return (
      <Card>
        <CardHeader title="Subscription" description="This school was set up before plans existed, so it has no limits yet." />
        <CardBody>
          <StartSubscriptionButton schoolId={school.id} plans={plans} />
        </CardBody>
      </Card>
    );
  }
  const full = school.currentStudents >= sub.studentLimit;
  const explain: Record<typeof sub.state, string> = {
    TRIAL: `Free trial until ${day(sub.endsAt)} (${sub.daysLeft} day${sub.daysLeft === 1 ? "" : "s"} left).`,
    ACTIVE: `Paid until ${day(sub.endsAt)} (${sub.daysLeft} day${sub.daysLeft === 1 ? "" : "s"} left).`,
    GRACE: `Ended ${day(sub.endsAt)}. Read-only until ${day(sub.graceEndsAt)}, then locked.`,
    LOCKED: `Ended ${day(sub.endsAt)}. Locked since ${day(sub.graceEndsAt)}: nobody can sign in until it is renewed. No data is deleted.`,
  };
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            Subscription <Badge tone={SUBSCRIPTION_TONES[sub.state]}>{SUBSCRIPTION_STATE_LABELS[sub.state]}</Badge>
          </span>
        }
        description={explain[sub.state]}
      />
      <CardBody className="space-y-4">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Plan</dt>
            <dd className="font-medium text-slate-900">{sub.planName}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Current students</dt>
            <dd className="font-medium text-slate-900">
              {school.currentStudents.toLocaleString("en-US")} of {sub.studentLimit.toLocaleString("en-US")}
              {full && (
                <span className="ml-2">
                  <Badge tone="warning">Limit reached</Badge>
                </span>
              )}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <RecordSubscriptionPaymentButton
            schoolId={school.id}
            today={todayIn("Africa/Accra")}
            plan={{ planName: sub.planName, price: sub.price, periodMonths: sub.periodMonths, countFrom: countFrom(sub.endsAt) }}
          />
          <ChangePlanButton schoolId={school.id} currentPlanId={sub.planId} plans={plans} />
          <ExtendSubscriptionButton schoolId={school.id} />
        </div>
      </CardBody>
    </Card>
  );
}

/** Where a payment made now would start counting from: the end date, or now if that has passed. */
function countFrom(endsAt: string): string {
  return new Date(Math.max(new Date(endsAt).getTime(), Date.now())).toISOString();
}

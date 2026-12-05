import { Mail, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { GuardedPage } from "@/components/layout/guarded-page";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { SearchInput } from "@/components/ui/search-input";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { InviteButton } from "@/features/users/components/invite-dialog";
import { InvitationActions, MemberActions } from "@/features/users/components/row-actions";
import { INVITABLE_ROLES } from "@/features/users/schemas";
import type { SchoolRole } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { ROLE_LABELS } from "@/lib/labels";
import { parsePageParams, parseSearchQuery } from "@/lib/pagination";
import { loadMembers, loadOpenInvitations } from "@/server/data/invitations";
import type { TenantContext } from "@/server/tenant/resolve";

export const metadata: Metadata = { title: "Users & access" };

type SearchParams = Record<string, string | string[] | undefined>;

export default function UsersAccessPage({ searchParams }: PageProps<"/users">) {
  return <GuardedPage page="/users">{async (ctx) => <UsersAccess ctx={ctx} searchParams={await searchParams} />}</GuardedPage>;
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" });

function roleFrom(value: SearchParams[string]): SchoolRole | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return (INVITABLE_ROLES as readonly string[]).includes(raw ?? "") ? (raw as SchoolRole) : null;
}

async function UsersAccess({ ctx, searchParams }: { ctx: TenantContext; searchParams: SearchParams }) {
  const { page, pageSize } = parsePageParams(searchParams);
  const q = parseSearchQuery(searchParams.q) ?? "";
  const role = roleFrom(searchParams.role);
  const [{ members, total }, invitations] = await Promise.all([
    loadMembers(ctx, { page, pageSize, q, role }),
    loadOpenInvitations(ctx),
  ]);

  const filterHref = (r: SchoolRole | null) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (r) params.set("role", r);
    const s = params.toString();
    return s ? `/users?${s}` : "/users";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & access"
        description="Everyone who can sign in to your school, and their roles. Changes are recorded in the audit log."
        actions={<InviteButton />}
      />

      {invitations.length > 0 && (
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Mail aria-hidden className="size-4 text-brand-500" /> Open invitations
              </span>
            }
            description="People who have been invited but haven't joined yet."
          />
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Email</TH>
                  <TH>Role</TH>
                  <TH>Invited by</TH>
                  <TH>Status</TH>
                  <TH className="text-right">
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {invitations.map((inv) => (
                  <TR key={inv.id}>
                    <TD className="font-medium text-slate-900">{inv.email}</TD>
                    <TD>{ROLE_LABELS[inv.role]}</TD>
                    <TD>{inv.invitedBy}</TD>
                    <TD>
                      {inv.expired ? (
                        <Badge tone="warning">Expired</Badge>
                      ) : (
                        <span className="text-sm text-slate-600">Expires {dateFmt.format(new Date(inv.expiresAt))}</span>
                      )}
                    </TD>
                    <TD>
                      <InvitationActions invitationId={inv.id} email={inv.email} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Users aria-hidden className="size-4 text-brand-500" /> Members
            </span>
          }
          description={`${total} ${total === 1 ? "person" : "people"}${role ? ` · ${ROLE_LABELS[role]}` : ""}${q ? ` matching “${q}”` : ""}`}
        />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-72">
              <SearchInput placeholder="Search by name or email" label="Search members" />
            </div>
            <nav aria-label="Filter by role" className="flex flex-wrap gap-1.5">
              {[null, ...INVITABLE_ROLES].map((r) => (
                <Link
                  key={r ?? "all"}
                  href={filterHref(r)}
                  aria-current={role === r ? "page" : undefined}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium",
                    role === r ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {r ? ROLE_LABELS[r] : "Everyone"}
                </Link>
              ))}
            </nav>
          </div>
        </CardBody>
        {members.length === 0 ? (
          <EmptyState icon={Users} title="No members found" description={q || role ? "Try a different search or filter." : "Invite your first staff member or parent."} />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Role</TH>
                  <TH>Status</TH>
                  <TH>Joined</TH>
                  <TH className="text-right">
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {members.map((m) => (
                  <TR key={m.membershipId}>
                    <TD>
                      <p className="font-medium text-slate-900">
                        {m.name} {m.isYou && <span className="font-normal text-slate-500">(you)</span>}
                      </p>
                      <p className="text-xs text-slate-500">{m.email}</p>
                    </TD>
                    <TD>{ROLE_LABELS[m.role]}</TD>
                    <TD>{m.status === "ACTIVE" ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Suspended</Badge>}</TD>
                    <TD className="text-sm text-slate-600">{dateFmt.format(new Date(m.joinedAt))}</TD>
                    <TD className="text-right">
                      {!m.isYou && (m.status === "ACTIVE" || m.status === "SUSPENDED") && (
                        <MemberActions membershipId={m.membershipId} name={m.name} status={m.status} />
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <div className="border-t border-slate-100 px-5 py-3">
          <Pagination pathname="/users" searchParams={searchParams} page={page} pageSize={pageSize} total={total} />
        </div>
      </Card>
    </div>
  );
}

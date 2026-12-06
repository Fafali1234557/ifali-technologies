import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { SchoolRole } from "@/generated/prisma/enums";
import { ROLE_LABELS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { requirePermission } from "@/server/permissions/guard";
import type { TenantContext } from "@/server/tenant/resolve";
import { scopedDb } from "@/server/tenant/scoped-db";

/**
 * The school's audit log, read-only, for school admins (permission "audit.view").
 *
 * Only this school's entries are shown. Events that belong to no school (for example a failed
 * sign-in for an email nobody has) are kept for IFALI support and are not shown here.
 * Entries can never be edited or deleted from the app.
 */

export const AUDIT_CATEGORIES = {
  access: { label: "People & access", prefixes: ["auth.", "tenant.", "access.", "user.", "membership."] },
  students: { label: "Students", prefixes: ["student.", "guardian."] },
  academics: { label: "Classes & calendar", prefixes: ["class.", "academic."] },
  finance: { label: "Fees & payments", prefixes: ["fee.", "invoice.", "payment."] },
  settings: { label: "School settings", prefixes: ["school."] },
  email: { label: "Email problems", prefixes: ["email."] },
  platform: { label: "IFALI account", prefixes: ["platform."] },
} as const;

export type AuditCategory = keyof typeof AUDIT_CATEGORIES;
export const AUDIT_CATEGORY_KEYS = Object.keys(AUDIT_CATEGORIES) as AuditCategory[];

export type AuditRow = {
  id: string;
  at: Date;
  action: string;
  actor: { name: string; email: string } | null;
  entityType: string | null;
  entityId: string | null;
  details: [string, string][];
  ipAddress: string | null;
};

export type AuditFilter = { page: number; pageSize: number; category: AuditCategory | null; actorUserId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Detail keys that hold money in pesewas. */
const MONEY_KEYS = new Set(["amount", "total", "totalBilled", "balance", "amountPaid"]);

function show(key: string, value: Prisma.JsonValue, currency: string): string {
  if (typeof value === "number" && MONEY_KEYS.has(key)) return formatMoney(value, currency);
  if (key === "role" && typeof value === "string" && value in ROLE_LABELS) return ROLE_LABELS[value as SchoolRole];
  if (Array.isArray(value)) return value.map((v) => show(key, v, currency)).join("; ");
  if (value && typeof value === "object") {
    return Object.entries(value)
      .map(([k, v]) => show(k, v ?? null, currency))
      .join(" ");
  }
  return String(value);
}

/** Turns stored details into short "label: value" pairs. Values are already small by design. */
function details(metadata: Prisma.JsonValue, currency: string): [string, string][] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return [];
  return Object.entries(metadata)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .slice(0, 8)
    .map(([k, v]) => {
      const label = k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
      const text = show(k, v ?? null, currency);
      return [label, text.length > 120 ? `${text.slice(0, 117)}…` : text];
    });
}

export async function listAuditLog(db: PrismaClient, ctx: TenantContext, f: AuditFilter): Promise<{ rows: AuditRow[]; total: number }> {
  requirePermission(ctx, "audit.view");
  const sdb = scopedDb(db, ctx.schoolId);
  const where: Prisma.AuditLogWhereInput = {
    schoolId: ctx.schoolId,
    ...(f.category ? { OR: AUDIT_CATEGORIES[f.category].prefixes.map((p) => ({ action: { startsWith: p } })) } : {}),
    ...(f.actorUserId && UUID.test(f.actorUserId) ? { actorUserId: f.actorUserId } : {}),
  };
  const [entries, total, school] = await Promise.all([
    sdb.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    }),
    sdb.auditLog.count({ where }),
    sdb.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { currency: true } }),
  ]);
  const ids = [...new Set(entries.map((e) => e.actorUserId).filter((id): id is string => !!id))];
  const users = ids.length ? await sdb.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const byId = new Map(users.map((u) => [u.id, u]));
  return {
    total,
    rows: entries.map((e) => {
      const u = e.actorUserId ? byId.get(e.actorUserId) : undefined;
      return {
        id: e.id,
        at: e.createdAt,
        action: e.action,
        actor: u ? { name: u.name, email: u.email } : null,
        entityType: e.entityType,
        entityId: e.entityId,
        // For refused pages and actions, say which one first.
        details: [
          ...(e.entityId && (e.entityType === "Page" || e.entityType === "Action") ? ([[e.entityType.toLowerCase(), e.entityId]] as [string, string][]) : []),
          ...details(e.metadata, school.currency),
        ],
        ipAddress: e.ipAddress,
      };
    }),
  };
}

/** Everyone who has ever been a member of this school, to filter the log by person. */
export async function listAuditPeople(db: PrismaClient, ctx: TenantContext) {
  requirePermission(ctx, "audit.view");
  const rows = await scopedDb(db, ctx.schoolId).schoolMembership.findMany({
    where: { schoolId: ctx.schoolId },
    select: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { user: { name: "asc" } },
  });
  const seen = new Map<string, { id: string; name: string; email: string }>();
  for (const r of rows) seen.set(r.user.id, r.user);
  return [...seen.values()];
}

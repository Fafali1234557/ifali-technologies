import { afterAll, describe, expect, it } from "vitest";
import { writeAudit } from "@/server/audit/audit";
import { db } from "@/server/db";

afterAll(async () => {
  await db.$disconnect();
});

describe("audit log", () => {
  it("is append-only: the database refuses updates, deletes and truncation", async () => {
    await writeAudit(db, { action: "tenant.access.denied", metadata: { test: true } });
    const row = await db.auditLog.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

    await expect(db.auditLog.update({ where: { id: row.id }, data: { action: "x" } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    await expect(db.$executeRawUnsafe('TRUNCATE "audit_logs"')).rejects.toThrow(/append-only/);

    const still = await db.auditLog.findUniqueOrThrow({ where: { id: row.id } });
    expect(still.action).toBe("tenant.access.denied");
  });
});

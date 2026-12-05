import { describe, expect, it } from "vitest";
import { TenantScopeError } from "@/server/errors";
import { applyTenantScope } from "@/server/tenant/scoped-db";

const A = "0190aaaa-0000-7000-8000-000000000001";
const B = "0190bbbb-0000-7000-8000-000000000002";
const M = "SchoolMembership";

describe("applyTenantScope", () => {
  it("adds the school to reads", () => {
    expect(applyTenantScope(M, "findMany", {}, A)).toEqual({ where: { schoolId: A } });
    expect(applyTenantScope(M, "findUnique", { where: { id: "x" } }, A)).toEqual({
      where: { id: "x", schoolId: A },
    });
    expect(applyTenantScope(M, "count", undefined, A)).toEqual({ where: { schoolId: A } });
  });

  it("refuses a read that names another school", () => {
    expect(() => applyTenantScope(M, "findMany", { where: { schoolId: B } }, A)).toThrow(TenantScopeError);
  });

  it("sets the school on create, and refuses another school", () => {
    expect(applyTenantScope(M, "create", { data: { role: "TEACHER" } }, A)).toEqual({
      data: { role: "TEACHER", schoolId: A },
    });
    expect(() => applyTenantScope(M, "create", { data: { schoolId: B } }, A)).toThrow(TenantScopeError);
    expect(() =>
      applyTenantScope(M, "create", { data: { school: { connect: { id: B } } } }, A),
    ).toThrow(TenantScopeError);
  });

  it("scopes every row of createMany", () => {
    const out = applyTenantScope(M, "createMany", { data: [{ role: "TEACHER" }, { role: "PARENT" }] }, A);
    expect(out.data).toEqual([
      { role: "TEACHER", schoolId: A },
      { role: "PARENT", schoolId: A },
    ]);
  });

  it("scopes updates and deletes, and refuses moving a record to another school", () => {
    expect(applyTenantScope(M, "update", { where: { id: "x" }, data: { status: "SUSPENDED" } }, A)).toEqual({
      where: { id: "x", schoolId: A },
      data: { status: "SUSPENDED" },
    });
    expect(applyTenantScope(M, "deleteMany", {}, A)).toEqual({ where: { schoolId: A } });
    expect(() =>
      applyTenantScope(M, "update", { where: { id: "x" }, data: { schoolId: B } }, A),
    ).toThrow(TenantScopeError);
  });

  it("scopes upsert on all three parts", () => {
    const out = applyTenantScope(M, "upsert", { where: { id: "x" }, create: { role: "PARENT" }, update: {} }, A);
    expect(out).toEqual({ where: { id: "x", schoolId: A }, create: { role: "PARENT", schoolId: A }, update: {} });
  });

  it("fails closed on operations it does not know", () => {
    expect(() => applyTenantScope(M, "someFutureOperation", {}, A)).toThrow(TenantScopeError);
  });
});

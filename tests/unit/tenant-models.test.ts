import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TENANT_MODELS } from "@/server/tenant/scoped-db";

/** Guards against adding a school-owned table and forgetting to protect it. */
describe("tenant model registry", () => {
  it("lists exactly the models that have a schoolId column", () => {
    const schema = readFileSync(path.resolve(import.meta.dirname, "../../prisma/schema.prisma"), "utf8");
    const modelsWithSchoolId = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
      .filter(([, , body]) => /^\s+schoolId\s/m.test(body ?? ""))
      .map(([, name]) => name)
      .sort();
    expect([...TENANT_MODELS].sort()).toEqual(modelsWithSchoolId);
  });
});

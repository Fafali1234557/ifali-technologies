import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { navigationFor, permissionsForPath } from "@/config/navigation";

const hrefs = (role: Parameters<typeof navigationFor>[0]) =>
  navigationFor(role).flatMap((s) => s.items.map((i) => i.href));

describe("role-based navigation", () => {
  it("teachers see no finance or administration links", () => {
    const links = hrefs("TEACHER");
    for (const href of ["/fees", "/invoices", "/payments", "/reports", "/users", "/settings", "/admissions"]) {
      expect(links, href).not.toContain(href);
    }
    expect(links).toEqual(expect.arrayContaining(["/dashboard", "/students", "/classes"]));
  });

  it("accountants see finance but not users or settings", () => {
    const links = hrefs("ACCOUNTANT");
    expect(links).toEqual(expect.arrayContaining(["/fees", "/invoices", "/payments", "/reports"]));
    expect(links).not.toContain("/users");
    expect(links).not.toContain("/settings");
  });

  it("parents only see their dashboard and family pages", () => {
    expect(hrefs("PARENT").sort()).toEqual(["/children", "/dashboard", "/my-fees"]);
  });

  it("admins see administration links", () => {
    expect(hrefs("SCHOOL_ADMIN")).toEqual(expect.arrayContaining(["/users", "/settings", "/admissions"]));
  });

  it("never returns an empty section", () => {
    for (const role of ["SCHOOL_ADMIN", "TEACHER", "ACCOUNTANT", "PARENT"] as const) {
      for (const section of navigationFor(role)) expect(section.items.length).toBeGreaterThan(0);
    }
  });

  it("only includes the development UI kit when asked", () => {
    expect(hrefs("PARENT")).not.toContain("/ui-kit");
    const withDev = navigationFor("PARENT", { includeDevTools: true }).flatMap((s) => s.items.map((i) => i.href));
    expect(withDev).toContain("/ui-kit");
  });
});

describe("every signed-in page is guarded on the server", () => {
  const appDir = path.resolve(import.meta.dirname, "../../src/app/(school)");
  const pages = readdirSync(appDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ route: `/${d.name}`, file: path.join(appDir, d.name, "page.tsx") }))
    .filter((p) => existsSync(p.file));

  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(10);
  });

  for (const page of pages) {
    it(`${page.route} checks access before rendering`, () => {
      const source = readFileSync(page.file, "utf8");
      const guarded = new RegExp(`<GuardedPage page="${page.route}"`).test(source);
      const devOnly = /process\.env\.NODE_ENV !== "development"\) notFound\(\)/.test(source) && /requireTenantContext\(/.test(source);
      expect(guarded || devOnly).toBe(true);
    });
  }

  it("every menu link has permissions configured and a page", () => {
    for (const role of ["SCHOOL_ADMIN", "TEACHER", "ACCOUNTANT", "PARENT"] as const) {
      for (const href of hrefs(role)) {
        expect(permissionsForPath(href), href).toBeDefined();
        expect(pages.map((p) => p.route), href).toContain(href);
      }
    }
  });
});

describe("every IFALI platform page checks for a platform admin", () => {
  const platformDir = path.resolve(import.meta.dirname, "../../src/app/platform");
  const files = readdirSync(platformDir, { recursive: true, encoding: "utf8" })
    .filter((f) => /(^|[\\/])(page|layout)\.tsx$/.test(f))
    .map((f) => path.join(platformDir, f));

  it("finds the pages", () => {
    expect(files.length).toBeGreaterThanOrEqual(4);
  });

  for (const file of files) {
    it(`${path.relative(platformDir, file)} loads through a platform admin check`, () => {
      const source = readFileSync(file, "utf8");
      // Every loader in src/server/data/platform.ts starts with requirePlatformAdmin().
      expect(source).toMatch(/from "@\/server\/data\/platform"/);
      expect(source).toMatch(/await loadPlatform\w+\(/);
    });
  }
});

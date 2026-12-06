import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // Tenant-isolation guard rail: outside src/server, code must not touch the
    // unscoped database client. Pages and actions go through src/server functions,
    // which apply the school scope. Type-only imports (enums, types) are fine.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/**", "src/generated/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/server/db",
              message: "Use a function in src/server/data or src/server/tenant instead.",
            },
            {
              name: "@/generated/prisma/client",
              message: "Database access belongs in src/server. Type-only imports are allowed.",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", ".next-e2e/**", ".next-build/**", "playwright-report/**", "test-results/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**"]),
]);

export default eslintConfig;

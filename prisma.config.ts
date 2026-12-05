// Prisma CLI configuration (used by `prisma migrate`, `prisma generate`, `prisma db seed`).
// Prisma 7 does not read .env by itself, so we load it here.
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});

// Prisma CLI configuration (#413). Since Prisma 7 the CLI reads the database
// URL and the seed command from here, and no longer loads `.env` by itself.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "ts-node-dev --transpile-only prisma/seed.ts",
  },
  datasource: {
    // Not `env()`: `prisma generate` (image build, CI) runs without a database.
    url: process.env.DATABASE_URL ?? "",
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});

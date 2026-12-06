import { readFileSync } from "fs";
import { join } from "path";
import { prisma } from "../db/prisma";

const INDEX_NAME = "ContactEmail_confirmed_address_key";
const MIGRATION_SQL = join(
  __dirname,
  "../../prisma/migrations/20261205200000_contact_email_one_account/migration.sql",
);

/**
 * #2881: one confirmed contact address per account is a partial unique index,
 * which Prisma cannot declare, so `prisma db push` (how the integration
 * database is built) leaves it out. Suites that rely on it apply the
 * migration's own statement, read from the file so the test runs what ships.
 */
export async function ensureConfirmedAddressIndex(): Promise<void> {
  const [{ exists }] = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM pg_class WHERE relname = ${INDEX_NAME}) AS "exists"`;
  if (exists) return;
  const sql = readFileSync(MIGRATION_SQL, "utf8");
  const match = sql.match(/CREATE UNIQUE INDEX "ContactEmail_confirmed_address_key"[\s\S]*?;/);
  if (!match) throw new Error(`Partial unique index not found in ${MIGRATION_SQL}`);
  await prisma.$executeRawUnsafe(match[0]);
}

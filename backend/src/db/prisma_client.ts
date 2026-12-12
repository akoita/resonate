import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

/** `pg` pool settings, as the adapter takes them. */
type PoolConfig = Exclude<ConstructorParameters<typeof PrismaPg>[0], string | { connect: unknown }>;

/**
 * Builds a Prisma Client for Postgres (#413).
 *
 * Since Prisma 7 the client talks to Postgres through the `pg` driver adapter
 * instead of Prisma's own engine. `pg` reads the connection URL differently,
 * so the URL parameters Prisma's engine used to apply are translated here:
 *
 * - `connection_limit` → pool `max` (the integration suites cap each suite's
 *   pool this way).
 * - `connect_timeout` (seconds) → `connectionTimeoutMillis`; when absent the
 *   engine's old 5 s default is kept, since `pg` would otherwise wait forever.
 * - `pool_timeout` is dropped: `pg` has no equivalent.
 * - `schema` → the adapter's `schema` option.
 * - `sslmode=prefer|require|no-verify` → TLS without certificate checks, which
 *   is what Prisma's engine did for those modes. `verify-ca`/`verify-full`
 *   verify the server certificate. With no `sslmode`, `pg` connects without
 *   TLS (Prisma's engine tried TLS first), so deployments that need TLS set
 *   `sslmode` in the URL.
 */
export function prismaPoolConfig(databaseUrl: string | undefined): { pool: PoolConfig; schema?: string } {
  if (!databaseUrl) return { pool: { connectionTimeoutMillis: 5_000 } };

  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return { pool: { connectionString: databaseUrl, connectionTimeoutMillis: 5_000 } };
  }

  const params = url.searchParams;
  const config: PoolConfig = { connectionTimeoutMillis: 5_000 };

  const limit = Number.parseInt(params.get("connection_limit") ?? "", 10);
  if (Number.isFinite(limit) && limit > 0) config.max = limit;

  const connectTimeout = Number.parseInt(params.get("connect_timeout") ?? "", 10);
  if (Number.isFinite(connectTimeout) && connectTimeout >= 0) {
    // Prisma's engine treated 0 as "no timeout", like `pg` does.
    config.connectionTimeoutMillis = connectTimeout * 1_000;
  }

  const sslmode = params.get("sslmode")?.toLowerCase();
  if (sslmode === "prefer" || sslmode === "require" || sslmode === "no-verify") {
    config.ssl = { rejectUnauthorized: false };
  } else if (sslmode === "verify-ca" || sslmode === "verify-full") {
    config.ssl = { rejectUnauthorized: true };
  }

  const schema = params.get("schema") || undefined;
  for (const name of ["connection_limit", "connect_timeout", "pool_timeout", "sslmode", "schema"]) {
    params.delete(name);
  }
  config.connectionString = url.toString();
  return { pool: config, schema };
}

/** A new Prisma Client on its own connection pool. Most code should import the shared `prisma` from `./prisma`. */
export function createPrismaClient(databaseUrl: string | undefined = process.env.DATABASE_URL): PrismaClient {
  const { pool, schema } = prismaPoolConfig(databaseUrl);
  return new PrismaClient({ adapter: new PrismaPg(pool, schema ? { schema } : undefined) });
}

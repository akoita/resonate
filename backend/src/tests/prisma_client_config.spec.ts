import { prismaPoolConfig } from "../db/prisma_client";

describe("prismaPoolConfig (#413, Prisma 7 pg adapter)", () => {
  it("keeps a 5 s connection timeout and no TLS for a plain URL", () => {
    const { pool, schema } = prismaPoolConfig("postgresql://u:p@db:5432/resonate");
    expect(pool).toEqual({ connectionString: "postgresql://u:p@db:5432/resonate", connectionTimeoutMillis: 5_000 });
    expect(schema).toBeUndefined();
  });

  it("translates Prisma engine parameters and strips them from the URL", () => {
    const { pool, schema } = prismaPoolConfig(
      "postgresql://u:p@db:5432/resonate?connection_limit=4&connect_timeout=10&pool_timeout=20&schema=app&application_name=api",
    );
    expect(pool.max).toBe(4);
    expect(pool.connectionTimeoutMillis).toBe(10_000);
    expect(schema).toBe("app");
    expect(pool.connectionString).toBe("postgresql://u:p@db:5432/resonate?application_name=api");
  });

  it.each(["prefer", "require", "no-verify", "REQUIRE"])("encrypts without certificate checks for sslmode=%s", (mode) => {
    expect(prismaPoolConfig(`postgresql://db/r?sslmode=${mode}`).pool.ssl).toEqual({ rejectUnauthorized: false });
  });

  it.each(["verify-ca", "verify-full"])("checks the certificate for sslmode=%s", (mode) => {
    expect(prismaPoolConfig(`postgresql://db/r?sslmode=${mode}`).pool.ssl).toEqual({ rejectUnauthorized: true });
  });

  it("leaves TLS off for sslmode=disable and ignores unreadable numbers", () => {
    const { pool } = prismaPoolConfig("postgresql://db/r?sslmode=disable&connection_limit=abc&connect_timeout=-1");
    expect(pool.ssl).toBeUndefined();
    expect(pool.max).toBeUndefined();
    expect(pool.connectionTimeoutMillis).toBe(5_000);
    expect(pool.connectionString).toBe("postgresql://db/r");
  });

  it("passes a URL it cannot parse through unchanged, and copes with none", () => {
    expect(prismaPoolConfig("not a url").pool.connectionString).toBe("not a url");
    expect(prismaPoolConfig(undefined).pool).toEqual({ connectionTimeoutMillis: 5_000 });
  });
});

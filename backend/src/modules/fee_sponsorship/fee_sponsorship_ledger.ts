import { Logger } from "@nestjs/common";
import { createRateLimitRedisClient, rateLimitStoreKind } from "../shared/rate_limit_storage";

/**
 * Counts the operations one account had sponsored in a day.
 *
 * The provider asks about the same operation more than once (an estimate, then
 * the real request), so an operation is remembered by its nonce and counted
 * once however often it is asked about.
 *
 * Counts live in Redis when the deployment has one, so the cap holds across
 * backend instances. When Redis cannot be reached the count continues in this
 * process, as the rate limiter does, and returns to Redis when it answers
 * again: an outage weakens the cap for its length instead of refusing every
 * sponsorship.
 */
export interface SponsoredFeeLedger {
  /** Records `operation` for `account` on `day` unless the cap is reached. */
  record(input: { account: string; day: string; operation: string; limit: number }): Promise<{
    allowed: boolean;
    count: number;
  }>;
}

/** The subset of an ioredis client the ledger uses, so tests can pass their own. */
export interface LedgerRedisClient {
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
}

/**
 * KEYS[1] the account's set of operations for the day.
 * ARGV[1] operation, ARGV[2] limit, ARGV[3] seconds to keep the set.
 * Returns { count, allowed 0|1 }.
 */
const RECORD_SCRIPT = `
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then
  return { redis.call('SCARD', KEYS[1]), 1 }
end
local count = redis.call('SCARD', KEYS[1])
if count >= tonumber(ARGV[2]) then
  return { count, 0 }
end
redis.call('SADD', KEYS[1], ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return { count + 1, 1 }
`;

const KEEP_SECONDS = 2 * 24 * 60 * 60;

export class MemorySponsoredFeeLedger implements SponsoredFeeLedger {
  private readonly days = new Map<string, Map<string, Set<string>>>();

  async record(input: { account: string; day: string; operation: string; limit: number }) {
    // Only the day being counted is kept.
    for (const day of this.days.keys()) {
      if (day !== input.day) this.days.delete(day);
    }
    const accounts = this.days.get(input.day) ?? new Map<string, Set<string>>();
    this.days.set(input.day, accounts);
    const operations = accounts.get(input.account) ?? new Set<string>();
    accounts.set(input.account, operations);

    if (operations.has(input.operation)) return { allowed: true, count: operations.size };
    if (operations.size >= input.limit) return { allowed: false, count: operations.size };
    operations.add(input.operation);
    return { allowed: true, count: operations.size };
  }
}

export class RedisSponsoredFeeLedger implements SponsoredFeeLedger {
  private readonly logger = new Logger(RedisSponsoredFeeLedger.name);
  private readonly fallback = new MemorySponsoredFeeLedger();
  private degraded = false;

  constructor(
    private readonly client: LedgerRedisClient,
    private readonly prefix = "feesponsorship",
  ) {}

  async record(input: { account: string; day: string; operation: string; limit: number }) {
    try {
      const reply = (await this.client.eval(
        RECORD_SCRIPT,
        1,
        `${this.prefix}:${input.day}:${input.account}`,
        input.operation,
        input.limit,
        KEEP_SECONDS,
      )) as [number, number];
      if (this.degraded) {
        this.degraded = false;
        this.logger.log("Sponsored-fee counts reachable again; counting across instances");
      }
      const [count, allowed] = reply.map(Number);
      return { allowed: allowed === 1, count };
    } catch (error) {
      if (!this.degraded) {
        this.degraded = true;
        this.logger.warn(
          `Sponsored-fee counts unavailable; counting per instance until they return (${
            error instanceof Error ? error.message : String(error)
          })`,
        );
      }
      return this.fallback.record(input);
    }
  }
}

/** The ledger this environment should use: Redis when the rate limiter uses it. */
export function createSponsoredFeeLedger(env: NodeJS.ProcessEnv = process.env): SponsoredFeeLedger {
  if (rateLimitStoreKind(env) === "memory") return new MemorySponsoredFeeLedger();
  return new RedisSponsoredFeeLedger(createRateLimitRedisClient(env));
}

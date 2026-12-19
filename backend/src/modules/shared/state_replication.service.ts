import { Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "crypto";
import { createClient, type RedisClientType } from "redis";

/**
 * Short-lived in-memory state shared between backend instances (#2952).
 *
 * Some state lives in process memory on purpose: it is small, changes often
 * and only matters for minutes (the listener's open players, play commands
 * waiting for their confirmation, the assistant chat queue). With more than
 * one backend instance, each instance must still see the same state, so every
 * change is published on a Redis channel and every other instance applies it
 * to its own copy.
 *
 * Fails open like `RedisCacheService`: without Redis (local development,
 * tests, an outage) nothing is published and each instance keeps its own
 * state, which is exactly the single-instance behaviour.
 */
export interface StateReplication {
  /** Tell the other instances about a change. Never throws. */
  publish(channel: string, message: unknown): void;
  /** Apply changes other instances publish. The handler never sees this instance's own changes. */
  subscribe(channel: string, handler: (message: unknown) => void): void;
}

type Envelope = { origin: string; message: unknown };

const CHANNEL_PREFIX = "resonate:replicated-state:";
const RETRY_AFTER_FAILURE_MS = 30_000;

@Injectable()
export class StateReplicationService implements StateReplication, OnModuleDestroy {
  private readonly logger = new Logger(StateReplicationService.name);
  /** Identifies this process, so it ignores its own messages. */
  private readonly origin = randomUUID();
  private publisher: RedisClientType | null = null;
  private subscriber: RedisClientType | null = null;
  private connecting: Promise<boolean> | null = null;
  private readonly handlers = new Map<string, Array<(message: unknown) => void>>();
  private readonly listening = new Set<string>();
  private warned = false;
  private retryAfter = 0;

  publish(channel: string, message: unknown): void {
    void this.connect().then(async (ready) => {
      if (!ready || !this.publisher) return;
      try {
        const envelope: Envelope = { origin: this.origin, message };
        await this.publisher.publish(CHANNEL_PREFIX + channel, JSON.stringify(envelope));
      } catch {
        // Fail open: the other instances miss this change, as without Redis.
      }
    });
  }

  subscribe(channel: string, handler: (message: unknown) => void): void {
    const list = this.handlers.get(channel) ?? [];
    list.push(handler);
    this.handlers.set(channel, list);
    void this.connect().then((ready) => (ready ? this.listen(channel) : undefined));
  }

  /** Connects if it can; true when changes are shared with other instances. */
  async whenReady(): Promise<boolean> {
    const ready = await this.connect();
    if (ready) await Promise.all([...this.handlers.keys()].map((channel) => this.listen(channel)));
    return ready;
  }

  /** Subscribe this instance to a Redis channel once. */
  private async listen(channel: string) {
    if (!this.subscriber || this.listening.has(channel)) return;
    this.listening.add(channel);
    try {
      await this.subscriber.subscribe(CHANNEL_PREFIX + channel, (raw) => this.deliver(channel, raw));
    } catch {
      this.listening.delete(channel);
    }
  }

  /** Apply one raw message from Redis to this instance. */
  private deliver(channel: string, raw: string) {
    let envelope: Envelope;
    try {
      envelope = JSON.parse(raw) as Envelope;
    } catch {
      return;
    }
    if (!envelope || envelope.origin === this.origin) return;
    for (const handler of this.handlers.get(channel) ?? []) {
      try {
        handler(envelope.message);
      } catch (error) {
        this.logger.warn(`Replicated state handler failed on ${channel}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private connect(): Promise<boolean> {
    // Once made, the clients reconnect by themselves: never replace them.
    if (this.publisher && this.subscriber) return Promise.resolve(this.publisher.isReady && this.subscriber.isReady);
    // Test suites run side by side on one Redis: they would see each other's
    // players. Only a suite that tests replication itself turns it on.
    if (process.env.NODE_ENV === "test" && process.env.STATE_REPLICATION_IN_TESTS !== "true") return Promise.resolve(false);
    // After a failed attempt, wait before trying again rather than on every change.
    if (Date.now() < this.retryAfter) return Promise.resolve(false);
    if (!this.connecting) {
      this.connecting = (async () => {
        let publisher: RedisClientType | null = null;
        let subscriber: RedisClientType | null = null;
        try {
          const host = process.env.REDIS_HOST || "localhost";
          const port = process.env.REDIS_PORT || "6379";
          let connected = false;
          publisher = createClient({
            url: `redis://${host}:${port}`,
            socket: {
              connectTimeout: 1500,
              // Give up fast at start; once connected, keep reconnecting in the background.
              reconnectStrategy: (retries) => (connected ? Math.min(250 * (retries + 1), 5000) : retries > 1 ? false : 250),
            },
          });
          publisher.on("error", () => undefined);
          await publisher.connect();
          subscriber = publisher.duplicate();
          subscriber.on("error", () => undefined);
          await subscriber.connect();
          connected = true;
          this.publisher = publisher;
          this.subscriber = subscriber;
          // Channels asked for before the connection was ready.
          for (const channel of this.handlers.keys()) await this.listen(channel);
          this.warned = false;
          return true;
        } catch (error) {
          await Promise.all(
            [subscriber, publisher].map((client) => (client?.isOpen ? client.quit().catch(() => undefined) : undefined)),
          );
          this.retryAfter = Date.now() + RETRY_AFTER_FAILURE_MS;
          if (!this.warned) {
            this.warned = true;
            this.logger.warn(
              `State replication unavailable; this instance keeps its own player state (${
                error instanceof Error ? error.message : String(error)
              })`,
            );
          }
          return false;
        } finally {
          this.connecting = null;
        }
      })();
    }
    return this.connecting;
  }

  async onModuleDestroy() {
    await Promise.all(
      [this.subscriber, this.publisher].map((client) => (client?.isOpen ? client.quit().catch(() => undefined) : undefined)),
    );
  }
}

/** Replication between services in one process, for tests: every bus delivers to the others. */
export function inProcessReplicationGroup() {
  const members: Array<Map<string, Array<(message: unknown) => void>>> = [];
  return function member(): StateReplication {
    const handlers = new Map<string, Array<(message: unknown) => void>>();
    members.push(handlers);
    return {
      publish(channel, message) {
        const copy = JSON.parse(JSON.stringify(message)) as unknown;
        for (const other of members) {
          if (other === handlers) continue;
          for (const handler of other.get(channel) ?? []) handler(copy);
        }
      },
      subscribe(channel, handler) {
        handlers.set(channel, [...(handlers.get(channel) ?? []), handler]);
      },
    };
  };
}

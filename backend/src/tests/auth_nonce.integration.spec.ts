import { AuthNonceService } from "../modules/auth/auth_nonce.service";
import { RedisCacheService } from "../modules/shared/redis_cache.service";

/** Two backend instances share sign-in nonces over Redis. */
describe("AuthNonceService (integration, Redis)", () => {
  const prefix = `auth_nonce_${Date.now()}_`;
  const caches: RedisCacheService[] = [];

  function instance() {
    const cache = new RedisCacheService();
    caches.push(cache);
    return new AuthNonceService(cache);
  }

  afterAll(async () => {
    await Promise.all(caches.map((cache) => cache.onModuleDestroy()));
  });

  it("spends on one instance a nonce another one issued, once", async () => {
    const [a, b] = [instance(), instance()];
    const key = `${prefix}Shared`;
    const nonce = await a.issue(key);

    expect(await b.peek(key)).toBe(nonce);
    expect(await b.consume(key, nonce)).toBe(true);
    expect(await a.consume(key, nonce)).toBe(false);
    expect(await b.consume(key, nonce)).toBe(false);
    expect(await a.peek(key)).toBeUndefined();
  });

  it("lets only one of many simultaneous attempts succeed", async () => {
    const [a, b] = [instance(), instance()];
    const key = `${prefix}race`;
    const nonce = await a.issue(key);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).consume(key, nonce)));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("refuses a wrong nonce and keeps the right one usable", async () => {
    const [a, b] = [instance(), instance()];
    const key = `${prefix}wrong`;
    const nonce = await a.issue(key);
    expect(await b.consume(key, "wrong")).toBe(false);
    expect(await b.consume(key, "")).toBe(false);
    expect(await b.consume(key, nonce)).toBe(true);
  });

  it("replaces the outstanding nonce when another instance issues a new one", async () => {
    const [a, b] = [instance(), instance()];
    const key = `${prefix}replaced`;
    const old = await a.issue(key);
    const current = await b.issue(key);
    expect(await a.consume(key, old)).toBe(false);
    expect(await a.consume(key, current)).toBe(true);
  });
});

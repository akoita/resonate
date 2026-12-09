import { PROOF_MAX_AGE_MS, emailOfSignIn, signInEmailProofConfig } from "../modules/email/sign_in_email_proof";

const config = { projectId: "11111111-2222-3333-4444-555555555555", origin: "https://app.example.org" };
const NOW = 1_800_000_000_000;
const proof = { authorization: `Bearer ${"a".repeat(40)}.b.c`, stamp: "s".repeat(64), timestamp: String(NOW - 1000) };
const answer = (body: unknown, status = 200) =>
  jest.fn(async () => ({ ok: status < 400, status, json: async () => body }));

describe("signInEmailProofConfig", () => {
  it("needs this deployment's project id and app origin", () => {
    expect(signInEmailProofConfig({})).toBeNull();
    expect(signInEmailProofConfig({ ZERODEV_PROJECT_ID: "nope", FRONTEND_URL: "https://app.example.org" })).toBeNull();
    expect(
      signInEmailProofConfig({ ZERODEV_PROJECT_ID: config.projectId, FRONTEND_URL: "https://app.example.org/, https://other.example" }),
    ).toEqual(config);
    expect(
      signInEmailProofConfig({
        PASSKEY_SERVER_URL: `https://passkeys.example/api/v4/${config.projectId}/`,
        FRONTEND_URL: "https://app.example.org",
      }),
    ).toEqual(config);
  });
});

describe("emailOfSignIn", () => {
  it("asks the provider with the browser's request and this deployment's project and origin", async () => {
    const fetch = answer({ emailContacts: [{ email: " Kira@Example.org " }], passkeys: [] });
    expect(await emailOfSignIn(config, proof, { fetch, now: () => NOW })).toEqual({ ok: true, email: "Kira@Example.org" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toBe(`https://kms.zerodev.app/api/v1/${config.projectId}/authenticators`);
    expect(init.headers).toMatchObject({
      authorization: proof.authorization,
      "x-stamp": proof.stamp,
      "x-timestamp": proof.timestamp,
      origin: config.origin,
    });
  });

  it("refuses a malformed or old request without calling the provider", async () => {
    const fetch = answer({});
    expect(await emailOfSignIn(config, { ...proof, authorization: "Basic abc" }, { fetch, now: () => NOW })).toEqual({ ok: false, reason: "malformed" });
    expect(await emailOfSignIn(config, { ...proof, stamp: "x\r\ninjected: 1" + "y".repeat(20) }, { fetch, now: () => NOW })).toEqual({ ok: false, reason: "malformed" });
    expect(await emailOfSignIn(config, { ...proof, timestamp: String(NOW - PROOF_MAX_AGE_MS - 1) }, { fetch, now: () => NOW })).toEqual({ ok: false, reason: "stale" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("gives no address when the provider refuses, fails, or knows none or several", async () => {
    const run = (fetch: ReturnType<typeof answer>) => emailOfSignIn(config, proof, { fetch, now: () => NOW });
    expect(await run(answer({ error: "forbidden" }, 403))).toEqual({ ok: false, reason: "refused" });
    expect(await run(answer({}, 502))).toEqual({ ok: false, reason: "unreachable" });
    expect(await run(answer({ emailContacts: [] }))).toEqual({ ok: false, reason: "no_email" });
    expect(await run(answer({ emailContacts: null }))).toEqual({ ok: false, reason: "no_email" });
    expect(await run(answer({ emailContacts: [{ email: "a@b.co" }, { email: "c@d.co" }] }))).toEqual({ ok: false, reason: "no_email" });
    expect(await run(answer({ emailContacts: [{ email: "not an address" }] }))).toEqual({ ok: false, reason: "no_email" });
    const broken = jest.fn(async () => { throw new Error("network"); });
    expect(await emailOfSignIn(config, proof, { fetch: broken as never, now: () => NOW })).toEqual({ ok: false, reason: "unreachable" });
  });
});

import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { challengeOf, WebAuthnService } from "../modules/webauthn/webauthn.service";

function credFor(challenge: string) {
  const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: "http://localhost:3001" })).toString("base64url");
  return { id: "x", rawId: "x", type: "public-key", response: { clientDataJSON: clientData } };
}

describe("passkey challenges", () => {
  it("reads the challenge a response answers", () => {
    expect(challengeOf(credFor("abc"))).toBe("abc");
    expect(challengeOf({ response: { clientDataJSON: "not json" } })).toBeNull();
    expect(challengeOf(null)).toBeNull();
  });

  it("keeps each issued challenge, so two sign-ins at once both find theirs, each used once", async () => {
    const service = new WebAuthnService() as unknown as {
      storeChallenge(key: string, challenge: string): void;
      consumeChallenge(key: string, cred: unknown): string | null;
    };
    const first = (await generateAuthenticationOptions({ rpID: "localhost" })).challenge;
    const second = (await generateAuthenticationOptions({ rpID: "localhost" })).challenge;
    service.storeChallenge("login:localhost", first);
    service.storeChallenge("login:localhost", second);

    expect(service.consumeChallenge("login:localhost", credFor(first))).toBe(first);
    expect(service.consumeChallenge("login:localhost", credFor(second))).toBe(second);
    expect(service.consumeChallenge("login:localhost", credFor(first))).toBeNull();
    expect(service.consumeChallenge("register:localhost", credFor(second))).toBeNull();
    expect(service.consumeChallenge("login:localhost", credFor("never-issued"))).toBeNull();
  });
});

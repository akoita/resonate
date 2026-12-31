import { testTranslator } from "../../i18n/testTranslator";
import { describe, expect, it } from "vitest";
import { signerCopy } from "./VaultSecurityCard";

describe("wallet security card wording", () => {
  it("talks about the passkey on a passkey account", () => {
    const copy = signerCopy(false, true, testTranslator("Wallet"));
    expect(copy.title).toBe("Passkey Signer");
    expect(copy.recovery).toContain("passkey is the only way");
    expect(signerCopy(false, false, testTranslator("Wallet")).status).toContain("Connect");
  });

  it("never mentions a passkey on an account opened with an emailed code (#2876)", () => {
    const copy = signerCopy(true, true, testTranslator("Wallet"));
    expect(copy.title).toBe("Email sign-in");
    expect(`${copy.status} ${copy.recovery}`).not.toMatch(/passkey/i);
    expect(copy.recovery).toContain("mailbox");
  });
});

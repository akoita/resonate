import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import path from "node:path";
import { legalTemplateValues, renderLegalMarkdown } from "./legalDocuments";

const require = createRequire(import.meta.url);
const { legalBuildInputs } = require("./build/legalBuildInputs.cjs") as {
  legalBuildInputs: (env: Record<string, string | undefined>, directory: string) => string;
};

const configuredEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  LEGAL_PUBLISH_MODE: "required",
  NEXT_PUBLIC_SITE_URL: "https://music.example",
  NEXT_PUBLIC_CHAIN_ID: "84532",
  NEXT_PUBLIC_PAYMENT_ASSETS_JSON: JSON.stringify([
    { symbol: "ETH", kind: "native", enabled: true },
    { symbol: "USDC", kind: "stablecoin", enabled: true },
  ]),
  NEXT_PUBLIC_OPERATOR_LEGAL_NAME: "Example Music SAS",
  NEXT_PUBLIC_OPERATOR_LEGAL_FORM: "SAS",
  NEXT_PUBLIC_OPERATOR_SHARE_CAPITAL: "1,000 EUR",
  NEXT_PUBLIC_OPERATOR_REGISTERED_OFFICE: "1 Example Street",
  NEXT_PUBLIC_OPERATOR_REGISTRY_ID: "RCS Example 123",
  NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL: "legal@example.test",
  NEXT_PUBLIC_OPERATOR_PUBLICATION_DIRECTOR: "Example Director",
  NEXT_PUBLIC_OPERATOR_HOSTING_PROVIDER: "Example Host, 2 Host Street",
  NEXT_PUBLIC_LEGAL_GOVERNING_LAW: "French law",
  NEXT_PUBLIC_LEGAL_JURISDICTION: "competent French courts",
  NEXT_PUBLIC_LEGAL_SUPERVISORY_AUTHORITY: "CNIL",
  NEXT_PUBLIC_LEGAL_MINIMUM_AGE: "18",
  NEXT_PUBLIC_LEGAL_EFFECTIVE_DATE: "20 September 2026",
  NEXT_PUBLIC_LEGAL_RESPONSE_WINDOW: "14 days",
};

describe("legal documents", () => {
  it("fails closed for a publish build with missing operator configuration", () => {
    expect(() => legalTemplateValues({ NODE_ENV: "test", LEGAL_PUBLISH_MODE: "required" })).toThrow(
      /Missing required legal build variables/,
    );
  });

  it("resolves every placeholder from deployment configuration", () => {
    const markdown = renderLegalMarkdown("imprint", configuredEnv);
    expect(markdown).toContain("Example Music SAS");
    expect(markdown).toContain("Example Host, 2 Host Street");
    expect(markdown).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(markdown).not.toContain("Template — not any deployment");
  });

  it("does not expose the canonical deployment origin in legal copy", () => {
    const markdown = renderLegalMarkdown("terms", configuredEnv);
    expect(markdown).toMatch(/use of this Resonate\s+service/);
    expect(markdown).not.toContain(configuredEnv.NEXT_PUBLIC_SITE_URL);
  });

  it("leaves out what speaks to the operator, and keeps the text around it", () => {
    for (const slug of ["terms", "privacy", "refunds", "imprint"] as const) {
      const markdown = renderLegalMarkdown(slug, configuredEnv);
      expect(markdown).not.toContain("⚖");
      expect(markdown).not.toContain("legal review");
      expect(markdown).not.toContain("github.com");
      expect(markdown).not.toMatch(/^>/m);
    }
    const terms = renderLegalMarkdown("terms", configuredEnv);
    expect(terms).toContain("## 1. Who you are contracting with\n\nResonate is operated by Example Music SAS");
    expect(terms).toContain("## 14. Law and disputes\n\nThese terms are governed by");
  });

  it("states how accounts start and what the email address is for", () => {
    const terms = renderLegalMarkdown("terms", configuredEnv);
    const privacy = renderLegalMarkdown("privacy", configuredEnv);
    expect(terms).toContain("You create an account with your email address");
    expect(terms).not.toContain("No email address");
    expect(privacy).toContain("**Your email address.**");
    expect(privacy).not.toContain("IPFS");
  });

  it("derives chain, asset, and credit values from canonical configuration", () => {
    const values = legalTemplateValues(configuredEnv);
    expect(values).toMatchObject({
      ACCEPTED_PAYMENT_ASSETS: "USDC",
      CHAIN_NAME: "Base Sepolia",
      CREDIT_CURRENCY: "USD cents",
    });
  });
});

describe("operatorContactEmail (#2667)", () => {
  it("returns the configured address, or null when it is not set", async () => {
    const { operatorContactEmail } = await import("./legalDocuments");
    expect(operatorContactEmail({ NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL: " help@example.org " } as unknown as NodeJS.ProcessEnv)).toBe("help@example.org");
    expect(operatorContactEmail({ NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL: "  " } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(operatorContactEmail({} as NodeJS.ProcessEnv)).toBeNull();
  });
});

describe("legal pages on the running server", () => {
  const templates = path.resolve(process.cwd(), "../docs/legal");

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("show the built text and values when the server has neither the files nor the variables", async () => {
    vi.stubEnv("LEGAL_BUILD_INPUTS", legalBuildInputs(configuredEnv, templates));
    vi.spyOn(process, "cwd").mockReturnValue("/nowhere/app");
    vi.resetModules();
    const built = await import("./legalDocuments");
    for (const slug of ["terms", "privacy", "refunds", "imprint"] as const) {
      expect(built.renderLegalMarkdown(slug)).toMatch(/^# /m);
    }
    expect(built.renderLegalMarkdown("imprint")).toContain("Example Music SAS");
    expect(built.operatorContactEmail()).toBe("legal@example.test");
  });

  it("stop a publish build when a value or the templates are missing", async () => {
    vi.stubEnv("LEGAL_BUILD_INPUTS", legalBuildInputs({ LEGAL_PUBLISH_MODE: "required" }, templates));
    vi.resetModules();
    await expect(import("./legalDocuments")).rejects.toThrow(/Missing required legal build variables/);
    expect(() => legalBuildInputs({ LEGAL_PUBLISH_MODE: "required" }, "/nowhere")).toThrow(/was not found/);
    expect(legalBuildInputs({}, "/nowhere")).toBe("");
  });

  it("carry only the values the legal pages use", () => {
    const { values } = JSON.parse(legalBuildInputs({ ...configuredEnv, SOME_TOKEN: "x" }, templates));
    expect(values).not.toHaveProperty("SOME_TOKEN");
  });
});

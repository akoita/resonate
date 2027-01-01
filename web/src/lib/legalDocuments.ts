import fs from "node:fs";
import path from "node:path";
import { isStablecoinAsset, type PaymentAsset } from "./payments";
import { chainName } from "./shows";
import { configuredChainId } from "./seo";

export type LegalDocumentSlug = "terms" | "privacy" | "refunds" | "imprint";

const FILES: Record<LegalDocumentSlug, string> = {
  terms: "terms-of-service.md",
  privacy: "privacy-policy.md",
  refunds: "refund-policy.md",
  imprint: "imprint.md",
};

const REQUIRED_ENV = {
  OPERATOR_LEGAL_NAME: "NEXT_PUBLIC_OPERATOR_LEGAL_NAME",
  OPERATOR_LEGAL_FORM: "NEXT_PUBLIC_OPERATOR_LEGAL_FORM",
  OPERATOR_SHARE_CAPITAL: "NEXT_PUBLIC_OPERATOR_SHARE_CAPITAL",
  OPERATOR_REGISTERED_OFFICE: "NEXT_PUBLIC_OPERATOR_REGISTERED_OFFICE",
  OPERATOR_REGISTRY_ID: "NEXT_PUBLIC_OPERATOR_REGISTRY_ID",
  OPERATOR_CONTACT_EMAIL: "NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL",
  OPERATOR_PUBLICATION_DIRECTOR: "NEXT_PUBLIC_OPERATOR_PUBLICATION_DIRECTOR",
  HOSTING_PROVIDER: "NEXT_PUBLIC_OPERATOR_HOSTING_PROVIDER",
  GOVERNING_LAW: "NEXT_PUBLIC_LEGAL_GOVERNING_LAW",
  JURISDICTION: "NEXT_PUBLIC_LEGAL_JURISDICTION",
  SUPERVISORY_AUTHORITY: "NEXT_PUBLIC_LEGAL_SUPERVISORY_AUTHORITY",
  MINIMUM_AGE: "NEXT_PUBLIC_LEGAL_MINIMUM_AGE",
  EFFECTIVE_DATE: "NEXT_PUBLIC_LEGAL_EFFECTIVE_DATE",
  RESPONSE_WINDOW: "NEXT_PUBLIC_LEGAL_RESPONSE_WINDOW",
} as const;

type LegalBuildInputs = { templates: Record<string, string>; values: Record<string, string> };

// Put into the build by next.config.js (see build/legalBuildInputs.cjs): the
// running server has no docs/legal and none of the operator values. Empty in
// unit tests, which read the repository's files and pass their own values.
const BUILD_INPUTS: LegalBuildInputs | null = process.env.LEGAL_BUILD_INPUTS
  ? (JSON.parse(process.env.LEGAL_BUILD_INPUTS) as LegalBuildInputs)
  : null;

const LEGAL_ENV: NodeJS.ProcessEnv = BUILD_INPUTS
  ? { ...BUILD_INPUTS.values, NODE_ENV: process.env.NODE_ENV }
  : process.env;

function legalTemplate(slug: LegalDocumentSlug): string {
  const file = FILES[slug];
  const built = BUILD_INPUTS?.templates[file];
  if (built) return built;
  const source = path.resolve(process.cwd(), "../docs/legal", file);
  if (!fs.existsSync(source)) throw new Error(`Legal template was not found: ${file}`);
  return fs.readFileSync(source, "utf8");
}

function acceptedPaymentAssets(env: NodeJS.ProcessEnv, strict: boolean): string {
  const raw = env.NEXT_PUBLIC_PAYMENT_ASSETS_JSON?.trim();
  if (!raw) {
    if (strict) throw new Error("Missing required legal build variable: NEXT_PUBLIC_PAYMENT_ASSETS_JSON");
    return "[accepted payment assets]";
  }
  try {
    const assets = JSON.parse(raw) as Array<Partial<PaymentAsset>>;
    // Prices are in stablecoins only; the native token is fee money.
    const symbols = [...new Set(assets
      .filter((asset) => asset.enabled !== false && typeof asset.symbol === "string" && isStablecoinAsset(asset))
      .map((asset) => String(asset.symbol).trim())
      .filter(Boolean))];
    if (symbols.length === 0) throw new Error("no enabled stablecoin symbols");
    return symbols.join(", ");
  } catch (error) {
    throw new Error(`Invalid NEXT_PUBLIC_PAYMENT_ASSETS_JSON for legal pages: ${String(error)}`);
  }
}

/** The operator's public contact address (#2667), or null when this deployment has not set one. */
export function operatorContactEmail(env: NodeJS.ProcessEnv = LEGAL_ENV): string | null {
  const value = env[REQUIRED_ENV.OPERATOR_CONTACT_EMAIL]?.trim();
  return value ? value : null;
}

export function legalTemplateValues(env: NodeJS.ProcessEnv = LEGAL_ENV): Record<string, string> {
  const values: Record<string, string> = {};
  const missing: string[] = [];
  const strict = env.LEGAL_PUBLISH_MODE === "required";

  for (const [placeholder, variable] of Object.entries(REQUIRED_ENV)) {
    const value = env[variable]?.trim();
    if (!value) {
      missing.push(variable);
      values[placeholder] = `[${placeholder.toLowerCase().replaceAll("_", " ")}]`;
    }
    else values[placeholder] = value;
  }

  if (strict && missing.length > 0) {
    throw new Error(`Missing required legal build variables: ${missing.join(", ")}`);
  }

  values.ACCEPTED_PAYMENT_ASSETS = acceptedPaymentAssets(env, strict);
  values.CHAIN_NAME = chainName(configuredChainId(env.NEXT_PUBLIC_CHAIN_ID));
  values.CREDIT_CURRENCY = "USD cents";
  return values;
}

function stripFrontmatter(markdown: string): string {
  return markdown.replace(/^---\n[\s\S]*?\n---\n/, "");
}

function stripTemplateNotes(markdown: string): string {
  return markdown
    .replace(/\n\*\*Template[\s\S]*?\[README\]\(README\.md\)\.\n\n/, "\n")
    // ⚖ notes speak to the operator who adapts the template, not to its users.
    .replace(/^> ⚖[^\n]*\n(?:>[^\n]*\n)*\n?/gm, "")
    .replace(/\n---\n\n## Questions for legal review[\s\S]*$/, "")
    .trim();
}

function rewriteLinks(markdown: string): string {
  return markdown
    .replaceAll("(terms-of-service.md)", "(/terms)")
    .replaceAll("(privacy-policy.md)", "(/privacy)")
    .replaceAll("(refund-policy.md)", "(/refunds)")
    .replaceAll("(imprint.md)", "(/imprint)");
}

export function renderLegalMarkdown(slug: LegalDocumentSlug, env: NodeJS.ProcessEnv = LEGAL_ENV): string {
  const source = legalTemplate(slug);
  const values = legalTemplateValues(env);
  const resolved = Object.entries(values).reduce(
    (document, [key, value]) => document.replaceAll(`{{${key}}}`, value),
    rewriteLinks(stripTemplateNotes(stripFrontmatter(source))),
  );
  const unresolved = [...resolved.matchAll(/\{\{([A-Z_]+)\}\}/g)].map((match) => match[1]);
  if (unresolved.length > 0) {
    throw new Error(`Unresolved legal placeholders in ${FILES[slug]}: ${[...new Set(unresolved)].join(", ")}`);
  }
  return resolved;
}

// The build loads this module, so a publish build with a missing value or an
// unresolved placeholder stops there, not when a visitor opens the page.
if (BUILD_INPUTS && LEGAL_ENV.LEGAL_PUBLISH_MODE === "required") {
  for (const slug of Object.keys(FILES) as LegalDocumentSlug[]) renderLegalMarkdown(slug);
}

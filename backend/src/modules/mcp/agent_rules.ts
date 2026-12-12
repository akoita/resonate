/**
 * The rules Resonate's agent tools follow, published where assistants connect
 * (#2811, ADR-TE-9.3): in `/.well-known/mcp.json`, on `GET /mcp`, and in the
 * MCP initialize response's `instructions`. The public page `/agent-rules`
 * and the User Guide show the same rules; `agent_rules.spec.ts` keeps all of
 * them in step with the ADRs they come from.
 */
import { MODEL_VOCABULARY_RESOURCE_URI } from "./mcp.constants";

export const AGENT_RULES_SCHEMA_VERSION = "resonate-agent-rules/v1";

export type AgentRule = {
  id: string;
  /** Decision the rule comes from, in docs/strategy/taste-engine-decisions.md. */
  source: string;
  title: string;
  text: string;
};

export const AGENT_RULES: readonly AgentRule[] = [
  {
    id: "no-paid-placement",
    source: "ADR-TE-2",
    title: "No paid placement",
    text: "No artist, label or partner can pay, accept a lower rate or trade a benefit to rank higher in recommendations, sessions, charts or crates.",
  },
  {
    id: "explainable-picks",
    source: "ADR-TE-2",
    title: "Every pick is explainable",
    text: "Every recommendation carries a reason a person can read, never another listener's history.",
  },
  {
    id: "artist-share-on-quotes",
    source: "ADR-TE-1",
    title: "The artist's share is shown on any quote",
    text: "Any quote lists each line, the rights obtained, the price, the artist share and the platform fee.",
  },
  {
    id: "no-spending-without-approval",
    source: "ADR-TE-1",
    title: "No spending without a quote a person approved",
    text: "No Resonate agent, and no outside assistant, buys anything without a priced quote that a person has seen and approved.",
  },
  {
    id: "listener-text-not-stored",
    source: "ADR-TE-8",
    title: "Listener text is not stored",
    text: "Text a listener types or speaks to the DJ is used for that request only and is not stored, unless the listener confirms a taste edit.",
  },
  {
    id: "permission-and-free-actions",
    source: "ADR-TE-9",
    title: "Assistants act only with permission, and for free",
    text: "An outside assistant acts for a listener only after the listener approves named permissions, which they can withdraw at any time. No permission can buy, pay, sign or move funds.",
  },
  {
    id: "assistant-plays-checked",
    source: "ADR-TE-9",
    title: "Assistant plays are checked before they count",
    text: "Plays started by an outside assistant are flagged and count toward no payout until they pass a check.",
  },
  {
    id: "artist-choices",
    source: "ADR-TE-9",
    title: "Agents follow each artist's choices",
    text: "Each artist chooses whether agents may play their music in focus sessions, find it for licensing on request, or ask to use it with AI. An artist who chose never is never asked.",
  },
  {
    id: "fully-ai-never-paid",
    source: "ADR-BM-5",
    title: "Fully AI-generated music is never paid",
    text: "Music generated from a prompt is free to make, play and share, but no one can buy, sell or license it, and it earns no payout. Human work made with AI help earns as usual.",
  },
] as const;

/** Public page with the same rules, relative to the web app. */
export const AGENT_RULES_PAGE_PATH = "/agent-rules";

export function buildAgentRules(frontendUrl?: string) {
  const base = frontendUrl || process.env.FRONTEND_URL || "http://localhost:3001";
  let page = AGENT_RULES_PAGE_PATH;
  try {
    page = new URL(AGENT_RULES_PAGE_PATH, base).toString();
  } catch {
    // Keep the relative path when FRONTEND_URL is not a URL.
  }
  return {
    schemaVersion: AGENT_RULES_SCHEMA_VERSION,
    page,
    rules: AGENT_RULES.map((rule) => ({ ...rule })),
  };
}

/**
 * The rules as plain text, for the MCP initialize `instructions`. The
 * producer endpoint (#2821) swaps the last line for its own scope.
 */
export function agentRulesInstructions(frontendUrl?: string, surface: "listener" | "pro" = "listener"): string {
  const { page } = buildAgentRules(frontendUrl);
  const scopeLine =
    surface === "pro"
      ? "This is the producer endpoint: catalog.search, stem.quote and stem.download (stem licences paid with x402). Listener tools are on /mcp."
      : "Listener tools need the listener to connect this assistant (OAuth) and approve each permission. Use catalog.search, track.about, artist.about and catalog.card without sign-in. This endpoint has no paid tools; producers license stems on /mcp/pro.";
  return [
    "Resonate is a music service where artists keep at least 85% of every sale. Its agent tools follow these public rules:",
    ...AGENT_RULES.map((rule, index) => `${index + 1}. ${rule.title}. ${rule.text}`),
    `Full rules: ${page}`,
    scopeLine,
    // #2851: what statuses and artist choices mean, without sign-in.
    `What each status and artist choice means: read the resource ${MODEL_VOCABULARY_RESOURCE_URI}.`,
  ].join("\n");
}

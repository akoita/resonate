/**
 * The rules Resonate's agent tools follow (#2811, ADR-TE-9.3), shown on the
 * public `/agent-rules` page. The MCP server publishes the same list
 * (`backend/src/modules/mcp/agent_rules.ts`); `agent_rules.spec.ts` in the
 * backend fails if the two differ or drift from the ADRs.
 */

export type AgentRule = {
  id: string;
  /** Decision the rule comes from (docs/strategy/taste-engine-decisions.md). */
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

/**
 * The published agent rules (#2811) stay in step with the decisions they come
 * from and with the public page: the server's list, the web page's list and
 * the ADR text must agree.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { AGENT_RULES, agentRulesInstructions, buildAgentRules } from "../modules/mcp/agent_rules";

const REPO = join(__dirname, "..", "..", "..");
const ADR_DOCS: Record<string, string> = {
  TE: readFileSync(join(REPO, "docs/strategy/taste-engine-decisions.md"), "utf8"),
  // ADR-BM-5 and its 2026-12-05 never-paid amendment.
  BM: readFileSync(join(REPO, "docs/strategy/business-model-phase0-decisions.md"), "utf8"),
};

/** Each rule, and the ADR wording that must still be there for it. */
const ANCHORS: Record<string, { adr: string; phrases: string[] }> = {
  "no-paid-placement": { adr: "ADR-TE-2", phrases: ["**No paid ranking.**", "can pay, accept a lower"] },
  "explainable-picks": { adr: "ADR-TE-2", phrases: ["**Categorical explanations.**", "carries a reason a"] },
  "artist-share-on-quotes": { adr: "ADR-TE-1", phrases: ["the price, the artist share and the platform fee"] },
  "no-spending-without-approval": { adr: "ADR-TE-1", phrases: ["buys anything without a priced quote that a person", "has seen and approved"] },
  "listener-text-not-stored": { adr: "ADR-TE-8", phrases: ["is not stored, unless the listener confirms a taste edit"] },
  "permission-and-free-actions": { adr: "ADR-TE-9", phrases: ["No permission can", "buy, pay, sign or move funds"] },
  "assistant-plays-checked": { adr: "ADR-TE-9", phrases: ["Plays started by an outside assistant are flagged and count toward no", "payout until they pass a check"] },
  "artist-choices": { adr: "ADR-TE-9", phrases: ["Each artist chooses what agents may do with their music", "an artist who chose never is never asked"] },
  "fully-ai-never-paid": { adr: "ADR-BM-5", phrases: ["never earns anyone money on Resonate", "sold to an agent, or licensed for a fee", "**Human work made with AI still earns.**"] },
};

function adrSection(id: string): string {
  const ADRS = ADR_DOCS[id.split("-")[1]];
  const start = ADRS.indexOf(`## ${id} —`);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = ADRS.indexOf("\n## ", start + 4);
  // The ADR text wraps lines; compare on single spaces.
  return ADRS.slice(start, next === -1 ? undefined : next).replace(/\s+/g, " ");
}

/** The rule objects in the web app's copy, read as data. */
function webRules(): Array<Record<string, string>> {
  const source = readFileSync(join(REPO, "web/src/lib/agentRules.ts"), "utf8");
  const block = source.slice(source.indexOf("AGENT_RULES"), source.lastIndexOf("] as const;"));
  return Array.from(block.matchAll(/\{\s*id: "([^"]+)",\s*source: "([^"]+)",\s*title: "([^"]+)",\s*text:\s*"([^"]+)",\s*\}/g)).map(
    ([, id, source, title, text]) => ({ id, source, title, text }),
  );
}

describe("published agent rules", () => {
  it("cover the rules ADR-TE-9.3 asks to publish plus the never-paid rule, each tied to its ADR", () => {
    expect(AGENT_RULES.map((rule) => rule.id).sort()).toEqual(Object.keys(ANCHORS).sort());
    for (const rule of AGENT_RULES) {
      const anchor = ANCHORS[rule.id];
      expect(rule.source).toBe(anchor.adr);
      const section = adrSection(anchor.adr);
      for (const phrase of anchor.phrases) expect(section).toContain(phrase);
    }
    // ADR-TE-9.3 names the five rules that must be published where assistants connect.
    const te9 = adrSection("ADR-TE-9");
    for (const named of ["no paid placement", "explainable picks", "artist share on any quote", "no spending without an approved quote", "listener text not stored"]) {
      expect(te9).toContain(named);
    }
  });

  it("are the same on the public page as on the MCP server", () => {
    expect(webRules()).toEqual(AGENT_RULES.map((rule) => ({ ...rule })));
  });

  it("are carried by the discovery document and the initialize instructions", () => {
    const published = buildAgentRules("https://app.example.test");
    expect(published.page).toBe("https://app.example.test/agent-rules");
    expect(published.rules).toHaveLength(AGENT_RULES.length);
    const instructions = agentRulesInstructions("https://app.example.test");
    for (const rule of AGENT_RULES) expect(instructions).toContain(rule.title);
    expect(instructions).toContain("https://app.example.test/agent-rules");
  });
});

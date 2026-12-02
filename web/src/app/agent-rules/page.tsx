import type { Metadata } from "next";
import Link from "next/link";
import { AGENT_RULES } from "../../lib/agentRules";

export const metadata: Metadata = {
  title: "Rules our agents follow",
  description:
    "The public rules Resonate's AI DJ and the assistants that connect to Resonate follow: no paid placement, explainable picks, no spending without your approval.",
};

/**
 * Public, signed-out page (#2811): the same rules the MCP server publishes
 * to assistants in its discovery file and initialize instructions.
 */
export default function AgentRulesPage() {
  return (
    <article className="legal-page agent-rules-page">
      <h1>Rules our agents follow</h1>
      <p>
        Resonate&apos;s AI DJ, and any AI assistant you connect to Resonate, follow these rules. We publish the
        same list to assistants where they connect, so they and you can read what to expect.
      </p>
      <ol className="agent-rules-list">
        {AGENT_RULES.map((rule) => (
          <li key={rule.id} id={rule.id}>
            <h2>{rule.title}</h2>
            <p>{rule.text}</p>
          </li>
        ))}
      </ol>
      <p>
        You decide what a connected assistant may do, and you can disconnect it at any time in{" "}
        <Link href="/settings?section=assistants">Settings, Connected assistants</Link>. More on how the DJ picks
        music: <Link href="/dj#how-your-dj-picks">How your DJ picks</Link>. Questions:{" "}
        <Link href="/help/connected-assistants">Connect an AI assistant</Link>.
      </p>
    </article>
  );
}

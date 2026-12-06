/**
 * How to add Resonate's MCP address to the main assistant apps. Settings →
 * Connected assistants renders these with the address filled in; the User
 * Guide carries the same steps in words. Every app signs in with OAuth and
 * registers itself, so nobody pastes a key.
 */
export type AssistantApp = {
  id: string;
  name: string;
  /** Short steps, in the app's own words. */
  steps: string[];
  /** A command or value to copy, with the address filled in. */
  copy?: { label: string; value: string };
  /** A link that opens the app's own install prompt. */
  open?: { label: string; href: string };
};

function base64(text: string) {
  if (typeof btoa === "function") return btoa(text);
  return Buffer.from(text, "utf8").toString("base64");
}

export function assistantApps(address: string): AssistantApp[] {
  return [
    {
      id: "claude",
      name: "Claude",
      steps: [
        "On claude.ai or the desktop app: Customize, Connectors, then + Add and Add custom connector.",
        "Name it Resonate and paste the address.",
        "Authentication: Sign in now. OAuth client: Register automatically.",
        "Choose Add, then Connect, and Allow on the Resonate page.",
      ],
      copy: { label: "Address", value: address },
    },
    {
      id: "claude-code",
      name: "Claude Code",
      steps: ["Run this in a terminal.", "In Claude Code, type /mcp, choose resonate and sign in."],
      copy: { label: "Command", value: `claude mcp add --transport http resonate ${address}` },
    },
    {
      id: "chatgpt",
      name: "ChatGPT",
      steps: [
        "On chatgpt.com in a browser: Plugins in the sidebar, then Add, then Add custom MCP server.",
        "Name it Resonate and paste the address. Authentication: OAuth.",
        "Tick I understand and want to continue, create it, then sign in and Allow on the Resonate page.",
        "Install the plugin. In a new chat, type @ and pick Resonate.",
      ],
      copy: { label: "Address", value: address },
    },
    {
      id: "codex",
      name: "Codex",
      steps: ["Run this in a terminal.", "Then run codex mcp login resonate and Allow on the Resonate page."],
      copy: { label: "Command", value: `codex mcp add resonate --url ${address}` },
    },
    {
      id: "vscode",
      name: "VS Code",
      steps: ["Open the link, choose Install, then Allow on the Resonate page when Copilot first uses it."],
      open: {
        label: "Add to VS Code",
        href: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "resonate", type: "http", url: address }))}`,
      },
      copy: { label: "Address", value: address },
    },
    {
      id: "cursor",
      name: "Cursor",
      steps: ["Open the link, choose Install, then sign in from Cursor's MCP settings."],
      open: {
        label: "Add to Cursor",
        href: `cursor://anysphere.cursor-deeplink/mcp/install?name=resonate&config=${encodeURIComponent(base64(JSON.stringify({ url: address })))}`,
      },
      copy: { label: "Address", value: address },
    },
    {
      id: "gemini-cli",
      name: "Gemini CLI",
      steps: ["Run this in a terminal.", "Then type /mcp auth resonate in Gemini CLI and Allow on the Resonate page."],
      copy: { label: "Command", value: `gemini mcp add --transport http resonate ${address}` },
    },
    {
      id: "other",
      name: "Other apps",
      steps: [
        "Look for remote MCP servers, custom connectors or integrations in the app's settings.",
        "Add a server of type HTTP (streamable HTTP) with the address.",
        "Choose OAuth sign-in, with automatic registration if asked. Never paste a password or key.",
      ],
      copy: { label: "Address", value: address },
    },
  ];
}

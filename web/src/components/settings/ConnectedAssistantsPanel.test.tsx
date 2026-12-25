import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { assistantApps } from "../../lib/assistantConnect";
import { TastePreview, assistantServerAddress, tasteSharingLabel } from "./ConnectedAssistantsPanel";
import { testTranslator } from "../../i18n/testTranslator";

const t = testTranslator("ConnectedAssistants");

describe("Connected assistants taste sharing (#2810)", () => {
  it("shows the summary exactly as the assistant receives it", () => {
    const html = renderToStaticMarkup(
      <TastePreview
        preview={{
          schemaVersion: "assistant-taste-summary/v1",
          summary: "This listener mostly listens to house and ambient.",
          genres: ["house", "ambient"],
          moods: ["warm"],
          energy: "medium",
          recentDiscoveries: 2,
          tasteMemory: "on",
        }}
      />,
    );
    expect(html).toContain("This listener mostly listens to house and ambient.");
    expect(html).toContain("house, ambient");
    expect(html).toContain("warm");
    expect(html).toContain("medium");
    expect(html).toContain("Never shared");
  });

  it("says when sharing is off, never read, or when it was last read", () => {
    expect(tasteSharingLabel({ sharing: false, lastReadAt: null }, t)).toMatch(/^Off · /);
    expect(tasteSharingLabel({ sharing: true, lastReadAt: null }, t)).toBe("On · Not read yet");
    expect(tasteSharingLabel({ sharing: true, lastReadAt: "2026-12-02T08:00:00.000Z" }, t)).toMatch(/^On · Last read /);
  });

  it("renders empty fields plainly when taste memory is off", () => {
    const html = renderToStaticMarkup(
      <TastePreview
        preview={{
          schemaVersion: "assistant-taste-summary/v1",
          summary: "This listener has turned taste memory off, so there is no taste summary to share.",
          genres: [],
          moods: [],
          energy: null,
          recentDiscoveries: 0,
          tasteMemory: "off",
        }}
      />,
    );
    expect(html).toContain("None yet");
    expect(html).toContain("Not known yet");
  });
});

describe("Connect an assistant address", () => {
  it("is this server's MCP endpoint, whatever the trailing slash", () => {
    expect(assistantServerAddress("https://api.example.test")).toBe("https://api.example.test/mcp");
    expect(assistantServerAddress("https://api.example.test/")).toBe("https://api.example.test/mcp");
  });
});


describe("Connect an assistant steps", () => {
  const address = "https://api.example.test/mcp";
  const apps = assistantApps(address);

  it("covers the main apps and a generic path, each with the address filled in", () => {
    expect(apps.map((app) => app.id)).toEqual(["claude", "claude-code", "chatgpt", "codex", "vscode", "cursor", "gemini-cli", "other"]);
    for (const app of apps) {
      expect(app.steps.length).toBeGreaterThan(0);
      expect(`${app.copy?.value ?? ""} ${app.open?.href ?? ""}`).toMatch(/api\.example\.test/);
    }
  });

  it("builds commands and install links that carry the exact address", () => {
    const byId = Object.fromEntries(apps.map((app) => [app.id, app]));
    expect(byId["claude-code"].copy?.value).toBe(`claude mcp add --transport http resonate ${address}`);
    expect(byId.codex.copy?.value).toBe(`codex mcp add resonate --url ${address}`);
    const vscode = decodeURIComponent(byId.vscode.open!.href.replace("vscode:mcp/install?", ""));
    expect(JSON.parse(vscode)).toEqual({ name: "resonate", type: "http", url: address });
    const config = new URL(byId.cursor.open!.href.replace("cursor://", "https://")).searchParams.get("config")!;
    expect(JSON.parse(Buffer.from(config, "base64").toString("utf8"))).toEqual({ url: address });
  });
});

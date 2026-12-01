import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AgentRunFailedNotice, AgentSessionRadarLine } from "./AgentSessionAside";

describe("AgentSessionAside", () => {
  it("says the queue keeps playing when the live set is this session's", () => {
    const html = renderToStaticMarkup(<AgentRunFailedNotice stillPlaying retrying={false} onRetry={vi.fn()} />);
    expect(html).toContain("What&#x27;s queued keeps playing.");
    expect(html).toContain("Try again");
  });

  it("disables the retry while a re-plan runs", () => {
    const html = renderToStaticMarkup(<AgentRunFailedNotice stillPlaying={false} retrying onRetry={vi.fn()} />);
    expect(html).toContain("couldn&#x27;t choose tracks just now.");
    expect(html).toMatch(/<button[^>]*disabled/);
  });

  it("shows nothing without radar news, and the session's saves and replays otherwise", () => {
    expect(renderToStaticMarkup(<AgentSessionRadarLine line={{ kind: "none" }} />)).toBe("");
    const session = renderToStaticMarkup(<AgentSessionRadarLine line={{ kind: "session", saved: 2, replayed: 1 }} />);
    expect(session).toContain("<strong>2</strong> saved");
    expect(session).toContain("<strong>1</strong> replayed");
    const pending = renderToStaticMarkup(<AgentSessionRadarLine line={{ kind: "pending", count: 1 }} />);
    expect(pending).toContain("track you played through this week is one save away");
  });
});

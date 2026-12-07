import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ token: null, connect: vi.fn() }) }));
vi.mock("../ui/Toast", () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock("../settings/TasteEditSection", () => ({
  default: ({ proposal }: { proposal: { items: unknown[] } }) => <div data-testid="taste-edit">{proposal.items.length} edits</div>,
}));

import { AskDjBox, AskDjReplyView, askDjAnalyticsPayload } from "./AskDjBox";
import { handOffToDj, takeDjHandoff } from "../../lib/askDjHandoff";

const view = (reply: React.ComponentProps<typeof AskDjReplyView>["reply"], trackCount = 3) =>
  renderToStaticMarkup(
    <AskDjReplyView reply={reply} token="t" trackCount={trackCount} onSave={vi.fn()} onDismiss={vi.fn()} addToast={vi.fn()} />,
  );

describe("AskDjBox (#2773)", () => {
  it("renders one labelled sentence box that says nothing typed is saved", () => {
    const html = renderToStaticMarkup(
      <AskDjBox token="t" sessionId={null} currentTrackId="trk-1" surface="now_playing" />,
    );
    expect(html).toContain("Ask the DJ");
    expect(html).toContain('maxLength="200"');
    expect(html).toContain('enterKeyHint="send"');
    expect(html).toContain("Nothing you type is kept.");
  });

  it("starts closed in Now Playing, with one short hint and no voice notice", () => {
    const html = renderToStaticMarkup(
      <AskDjBox token="t" sessionId={null} currentTrackId="trk-1" surface="now_playing" collapsible />,
    );
    expect(html).toMatch(/^<details class="ask-dj ask-dj--collapsible"/);
    expect(html).not.toMatch(/<details[^>]* open/);
    expect(html).toContain('<summary class="ask-dj__summary">');
    expect(html).toContain('aria-label="Ask the DJ"');
    expect(html).not.toContain("speech recognition");
    expect(html.match(/class="ask-dj__hint"/g)).toHaveLength(1);
  });

  it("hides the microphone where speech recognition is not available (#2774)", () => {
    // Server render and browsers without speech recognition: no button, no voice wording.
    const html = renderToStaticMarkup(
      <AskDjBox token="t" sessionId={null} currentTrackId="trk-1" surface="now_playing" />,
    );
    expect(html).not.toContain("ask-dj__mic");
    expect(html).not.toContain("Voice input");
  });

  it("shows each answer line with where its fact comes from", () => {
    const html = view({
      kind: "answer",
      lines: [
        { text: "It's by Ama.", source: "credits" },
        { text: "The key is not known yet.", source: "measurement" },
        { text: "I can only answer from what Resonate knows.", source: null },
      ],
    });
    expect(html).toContain("It&#x27;s by Ama.");
    expect(html).toContain("From the release credits");
    expect(html).toContain("Measured from the full mix");
    expect(html.match(/ask-dj__source/g)).toHaveLength(2);
    expect(html).toContain('role="status"');
  });

  it("asks before saving the session as a playlist", () => {
    const html = view({ kind: "playlist", status: "confirm" }, 12);
    expect(html).toContain("Save the 12 tracks of this session as a playlist?");
    expect(html).toContain("Save playlist");
    expect(html).toContain("Not now");
    expect(view({ kind: "playlist", status: "saved", playlistId: "p1" })).toContain('href="/playlist/p1"');
  });

  it("offers a remembered taste only as a confirmed edit", () => {
    const html = view({ kind: "remember", proposal: { key: "1", items: [{}, {}] as never } });
    expect(html).toContain("Nothing changes until you apply it.");
    expect(html).toContain('data-testid="taste-edit"');
  });

  it("links to the AI DJ for what this surface cannot do", () => {
    expect(view({ kind: "note", text: "Steering works while an AI DJ session is live.", href: { label: "Open AI DJ", to: "/dj" } }))
      .toContain('href="/dj"');
  });
});

describe("askDjHandoff", () => {
  it("counts a sentence by labels only, never its words (#2776)", () => {
    const payload = askDjAnalyticsPayload(
      {
        intent: "ask",
        topics: ["who"],
        routedBy: "model",
        routeOutcome: "cache",
        grounded: true,
        answer: [{ text: "It's by Ama.", source: "credits" }],
        trackId: "trk-1",
      },
      { surface: "now_playing", currentTrackId: "trk-1" },
    );
    expect(payload).toEqual({
      surface: "now_playing",
      trackId: "trk-1",
      intent: "ask",
      routedBy: "model",
      routeOutcome: "cache",
      topics: ["who"],
      answered: true,
      grounded: true,
    });
    expect(JSON.stringify(payload)).not.toContain("Ama");
    expect(askDjAnalyticsPayload({ intent: "unclear", topics: [], routedBy: "rules" }, { surface: "ai_dj" })).toEqual({
      surface: "ai_dj",
      intent: "unclear",
      routedBy: "rules",
      topics: [],
      answered: false,
    });
  });

  it("hands one sentence over once, in memory", () => {
    handOffToDj({ intent: "steer", text: "a bit slower" });
    expect(takeDjHandoff()).toEqual({ intent: "steer", text: "a bit slower" });
    expect(takeDjHandoff()).toBeNull();
    handOffToDj({ intent: "start", text: "x".repeat(500) });
    expect(takeDjHandoff()?.text).toHaveLength(200);
  });
});

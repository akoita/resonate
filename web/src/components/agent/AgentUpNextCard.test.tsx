import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AgentUpNextCard from "./AgentUpNextCard";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ token: null, connect: vi.fn() }) }));
vi.mock("../ui/Toast", () => ({ useToast: () => ({ addToast: vi.fn() }) }));
import type { UpNextItem } from "../../lib/agentUpNext";

const item = (id: string, extra: Partial<UpNextItem> = {}): UpNextItem => ({
  id,
  title: `Title ${id}`,
  artist: `Artist ${id}`,
  artistId: null,
  artworkUrl: `https://cdn.test/${id}.jpg`,
  reason: `Reason ${id}`,
  sourceLabel: "Picked by the AI curator",
  queueIndex: 0,
  ...extra,
});

function baseProps(overrides: Partial<React.ComponentProps<typeof AgentUpNextCard>> = {}) {
  return {
    sessionLive: true,
    now: item("now", { reason: "Fits this session intent" }),
    upNext: [item("n1"), item("n2"), item("n3")],
    busy: null,
    onSkip: vi.fn(),
    onNotThis: vi.fn(),
    onMoreLikeThis: vi.fn(),
    ...overrides,
  };
}

type Node = React.ReactNode;
type ButtonProps = { "aria-label"?: string; onClick?: () => void; disabled?: boolean };
type Found = { label: string; onClick?: () => void; disabled?: boolean };

/** Expand the card's pure components and collect its buttons, so click handlers can be called. */
function buttons(node: Node, found: Found[] = []): Found[] {
  if (Array.isArray(node)) {
    node.forEach((child) => buttons(child, found));
    return found;
  }
  if (!React.isValidElement(node)) return found;
  const element = node as React.ReactElement<ButtonProps & { children?: Node }>;
  if (typeof element.type === "function") {
    return buttons((element.type as (props: unknown) => Node)(element.props), found);
  }
  if (element.type === "button") {
    found.push({ label: element.props["aria-label"] ?? "", onClick: element.props.onClick, disabled: element.props.disabled });
  }
  buttons(element.props.children, found);
  return found;
}

describe("AgentUpNextCard", () => {
  it("shows the playing track and the next picks with artwork, artist and one plain reason each", () => {
    const html = renderToStaticMarkup(<AgentUpNextCard {...baseProps()} />);
    expect(html).toContain("Now &amp; Up next");
    expect(html).toContain("Now playing");
    expect(html).toContain("Up next");
    for (const id of ["now", "n1", "n2", "n3"]) {
      expect(html).toContain(`Title ${id}`);
      expect(html).toContain(`Artist ${id}`);
      expect(html).toContain(`https://cdn.test/${id}.jpg`);
    }
    expect(html).toContain("Fits this session intent");
    expect(html).toContain("Reason n1");
    expect(html).toContain("Picked by the AI curator");
  });

  it("shows no score, runtime or developer strings", () => {
    const html = renderToStaticMarkup(<AgentUpNextCard {...baseProps()} />);
    expect(html).not.toMatch(/score/i);
    expect(html).not.toMatch(/runtime/i);
    expect(html).not.toContain("Next AI Pick");
    expect(html).not.toContain("BPM");
  });

  it("says a rule-based pick came from the filters and never claims an AI pick", () => {
    const rules = { sourceLabel: "Picked from your filters" };
    const html = renderToStaticMarkup(
      <AgentUpNextCard {...baseProps({ now: item("now", rules), upNext: [item("n1", rules)] })} />,
    );
    expect(html).toContain("Picked from your filters");
    expect(html).not.toContain("AI curator");
    expect(html).not.toContain("unavailable");
  });

  it("falls back to a placeholder when a pick has no artwork, and omits a missing reason", () => {
    const html = renderToStaticMarkup(
      <AgentUpNextCard {...baseProps({ now: null, upNext: [item("n1", { artworkUrl: null, reason: null })] })} />,
    );
    expect(html).toContain("aid-un-art--placeholder");
    expect(html).not.toContain("aid-un-reason");
  });

  it("idle: one line pointing to the prompt, no buttons", () => {
    const html = renderToStaticMarkup(
      <AgentUpNextCard {...baseProps({ sessionLive: false, now: null, upNext: [] })} />,
    );
    expect(html).toContain("Describe what you want to hear, then start the DJ");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("aid-session-pill");
  });

  it("live with nothing queued yet says the DJ is choosing", () => {
    const html = renderToStaticMarkup(
      <AgentUpNextCard {...baseProps({ now: null, upNext: [] })} />,
    );
    expect(html).toContain("The DJ is choosing what to play");
    expect(html).toContain('aid-session-pill active">Live');
    expect(html).not.toContain("<button");
  });

  it("labels each action with the track and artist for screen readers", () => {
    const found = buttons(AgentUpNextCard(baseProps()));
    const labels = found.map((button) => button.label);
    expect(labels).toEqual([
      "Skip Title now by Artist now",
      "Not this: Title now by Artist now",
      "More like this: Title now by Artist now",
      "Not this: Title n1 by Artist n1",
      "More like this: Title n1 by Artist n1",
      "Not this: Title n2 by Artist n2",
      "More like this: Title n2 by Artist n2",
      "Not this: Title n3 by Artist n3",
      "More like this: Title n3 by Artist n3",
    ]);
    const html = renderToStaticMarkup(<AgentUpNextCard {...baseProps()} />);
    expect(html).toContain('aria-label="Not this: Title n1 by Artist n1"');
    expect(html).toContain('type="button"');
  });

  it("calls the right handler with the right item", () => {
    const props = baseProps();
    const found = buttons(AgentUpNextCard(props));
    const press = (label: string) => found.find((button) => button.label === label)!.onClick!();
    press("Skip Title now by Artist now");
    expect(props.onSkip).toHaveBeenCalledTimes(1);
    press("Not this: Title n2 by Artist n2");
    expect(props.onNotThis).toHaveBeenCalledWith(props.upNext[1]);
    press("More like this: Title now by Artist now");
    expect(props.onMoreLikeThis).toHaveBeenCalledWith(props.now);
  });

  it("offers Skip only when something is queued after the playing track", () => {
    const labels = buttons(AgentUpNextCard(baseProps({ upNext: [] }))).map((button) => button.label);
    expect(labels.some((label) => label.startsWith("Skip"))).toBe(false);
  });

  it("disables every action while one is in flight, and marks the busy one", () => {
    const props = baseProps({ busy: { action: "not_this", id: "n1" } });
    expect(buttons(AgentUpNextCard(props)).every((button) => button.disabled === true)).toBe(true);
    const html = renderToStaticMarkup(<AgentUpNextCard {...props} />);
    expect(html).toContain('aria-busy="true"');
  });

  it("shows a calm notice and My Mix availability as status text", () => {
    const html = renderToStaticMarkup(
      <AgentUpNextCard
        {...baseProps({
          notice: "The DJ needs a moment. Your queue keeps playing.",
          mixCoverage: { lanes: [{ id: "lane_0123456789abcdef0123456789abcdef", label: "Soul", requested: 3, matched: 1 }] },
        })}
      />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("The DJ needs a moment. Your queue keeps playing.");
    expect(html).toContain("My Mix availability");
    expect(html).not.toContain("lane_0123456789abcdef0123456789abcdef");
  });
});

describe("Now & Up next, artist first (#2750)", () => {
  it("leads each row with the artist, linked to their page, with Follow", () => {
    const html = renderToStaticMarkup(
      <AgentUpNextCard {...baseProps({ now: item("n", { artistId: "artist-1" }), upNext: [item("u1")] })} />,
    );
    expect(html).toMatch(/<a class="aid-un-artist" href="\/artist\/artist-1">Artist n<\/a>/);
    expect(html.indexOf(">Artist n<")).toBeLessThan(html.indexOf(">Title n<"));
    expect(html).toContain(">Follow</button>");
    // No profile known: plain text, no Follow.
    expect(html).toContain('<span class="aid-un-artist">Artist u1</span>');
    expect(html.match(/>Follow<\/button>/g)).toHaveLength(1);
  });

  it("shows a starting state until the first track arrives", () => {
    const html = renderToStaticMarkup(<AgentUpNextCard {...baseProps({ now: null, upNext: [], starting: true })} />);
    expect(html).toContain('data-testid="agent-up-next-starting"');
    expect(html).toContain("Picking your first tracks…");
    const playing = renderToStaticMarkup(<AgentUpNextCard {...baseProps({ now: item("n"), upNext: [], starting: true })} />);
    expect(playing).not.toContain("Picking your first tracks");
  });

  it("offers Resume with no live session, and calls it", () => {
    const onResume = vi.fn();
    const props = baseProps({ sessionLive: false, now: null, upNext: [], resume: { label: "Late night · Low energy", onResume } });
    const html = renderToStaticMarkup(<AgentUpNextCard {...props} />);
    expect(html).toContain("Pick up where you left off: <strong>Late night · Low energy</strong>");
    expect(html).toContain('aria-label="Resume your last session: Late night · Low energy"');
    expect(renderToStaticMarkup(<AgentUpNextCard {...baseProps({ sessionLive: false, now: null, upNext: [] })} />))
      .toContain("Describe what you want to hear");
  });

  describe("Steer the DJ (#2772)", () => {
    const steer = (extra = {}) => ({
      label: null,
      message: null,
      canUndo: false,
      onSteer: vi.fn(),
      onUndo: vi.fn(),
      onClear: vi.fn(),
      ...extra,
    });

    it("offers a labelled steer box while the session plays", () => {
      const html = renderToStaticMarkup(<AgentUpNextCard {...baseProps({ steer: steer() })} />);
      expect(html).toContain("Steer the DJ");
      expect(html).toMatch(/<label[^>]*for="[^"]+"[^>]*>Steer the DJ<\/label>/);
      expect(html).toContain('maxLength="200"');
      expect(html).toContain('enterKeyHint="send"');
      expect(html).toContain('role="status"');
      expect(html).not.toContain("Remove steer");
      expect(html).not.toContain(">Undo<");
    });

    it("shows the steer in force as a removable chip, Undo and the last message", () => {
      const html = renderToStaticMarkup(
        <AgentUpNextCard
          {...baseProps({ steer: steer({ label: "Slower, no drill", canUndo: true, message: "2 new picks in Up next." }) })}
        />,
      );
      expect(html).toContain("Slower, no drill");
      expect(html).toContain('aria-label="Remove steer: Slower, no drill"');
      expect(html).toContain(">Undo<");
      expect(html).toContain("2 new picks in Up next.");
    });

    it("hides the steer box without a live session or picks", () => {
      expect(renderToStaticMarkup(<AgentUpNextCard {...baseProps({ sessionLive: false, steer: steer() })} />)).not.toContain(
        "agent-up-next-steer",
      );
      expect(
        renderToStaticMarkup(<AgentUpNextCard {...baseProps({ now: null, upNext: [], steer: steer() })} />),
      ).not.toContain("agent-up-next-steer");
    });
  });
});

describe("AgentUpNextCard About this track (#2771)", () => {
  it("offers About this track for the track playing now", () => {
    const html = renderToStaticMarkup(
      <AgentUpNextCard {...baseProps({ about: { sessionId: "s1", token: null } })} />,
    );
    expect(html).toContain('data-testid="track-about"');
    expect(html).toContain("About this track");
  });

  it("hides it without a track playing now or without the prop", () => {
    expect(renderToStaticMarkup(<AgentUpNextCard {...baseProps()} />)).not.toContain("track-about");
    expect(
      renderToStaticMarkup(<AgentUpNextCard {...baseProps({ now: null, about: { sessionId: "s1", token: null } })} />),
    ).not.toContain('data-testid="track-about"');
  });
});

describe("AgentUpNextCard Ask the DJ (#2773)", () => {
  const steer = { label: "Slower", message: null, canUndo: false, onSteer: vi.fn(), onUndo: vi.fn(), onClear: vi.fn() };

  it("replaces the steer input with Ask the DJ and keeps the steer chip", () => {
    const html = renderToStaticMarkup(
      <AgentUpNextCard {...baseProps({ steer, ask: { token: "t", sessionId: "s1", currentTrackId: "now" } })} />,
    );
    expect(html).toContain('data-testid="ask-dj"');
    expect(html).not.toContain('class="aid-un-steer-form"');
    expect(html).toContain("Remove steer: Slower");
  });

  it("keeps Steer the DJ without the ask prop", () => {
    const html = renderToStaticMarkup(<AgentUpNextCard {...baseProps({ steer })} />);
    expect(html).toContain('class="aid-un-steer-form"');
    expect(html).not.toContain('data-testid="ask-dj"');
  });
});

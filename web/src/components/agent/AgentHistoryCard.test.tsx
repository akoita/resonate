import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AgentHistoryCard, {
  formatListened,
  HISTORY_PREVIEW_COUNT,
  sessionPlaylistName,
  sessionTitle,
  sessionTrackIds,
} from "./AgentHistoryCard";
import type { AgentSession, AgentSessionFilters } from "../../lib/api";
import { LEGACY_PRESET_NAMES } from "./sessionPresetData";
import { testTranslator } from "../../i18n/testTranslator";

const t = testTranslator("Dj");

function session(): AgentSession {
  return {
    id: "s-1",
    budgetCapUsd: 5,
    spentUsd: 1.5,
    startedAt: "2026-10-02T10:00:00.000Z",
    endedAt: "2026-10-02T10:30:00.000Z",
    agentTransactions: [],
    licenses: [
      {
        id: "lic-1",
        trackId: "t-1",
        type: "remix",
        priceUsd: 0.75,
        recommendation: { reason: "taste_match" },
        track: {
          id: "t-1",
          title: "Night Drive",
          artist: "Ada",
          releaseId: "r-1",
          release: { id: "r-1", title: "Nights", artworkMimeType: null },
        },
      },
    ],
  } as unknown as AgentSession;
}

function emptySession(index: number): AgentSession {
  return {
    id: `session-${index}`,
    budgetCapUsd: 10,
    spentUsd: 0,
    startedAt: new Date(Date.UTC(2026, 9, 1, index)).toISOString(),
    endedAt: new Date(Date.UTC(2026, 9, 1, index, 5)).toISOString(),
    licenses: [],
    agentTransactions: [],
  };
}

const tenSessions = Array.from({ length: 10 }, (_, index) => emptySession(index));

describe("AgentHistoryCard", () => {
  it("lists picked tracks without prices, spend, or license badges (#2036)", () => {
    const html = renderToStaticMarkup(<AgentHistoryCard sessions={[session()]} totalCount={1} isLoading={false} />);

    expect(html).toContain("Night Drive");
    expect(html).toContain("Ada");
    expect(html).toContain("1 track");
    expect(html).not.toContain("$");
    expect(html).not.toMatch(/remix|personal|commercial/i);
  });

  it("shows the lifetime count and a window note when older sessions are not listed", () => {
    const html = renderToStaticMarkup(<AgentHistoryCard sessions={tenSessions} totalCount={34} isLoading={false} />);

    expect(html).toContain('<span class="aid-count-badge">34</span>');
    expect(html).toContain("Your history keeps your 10 most recent of 34 sessions.");
  });

  it("shows the lifetime session and track counts moved from the status card (#2237)", () => {
    const html = renderToStaticMarkup(
      <AgentHistoryCard sessions={tenSessions} totalCount={34} totalTracks={212} isLoading={false} />,
    );
    expect(html).toContain("34 sessions · 212 tracks picked");
    expect(
      renderToStaticMarkup(<AgentHistoryCard sessions={[]} totalCount={1} totalTracks={1} isLoading={false} />),
    ).toContain("1 session · 1 track picked");
    expect(
      renderToStaticMarkup(<AgentHistoryCard sessions={tenSessions} totalCount={34} isLoading={false} />),
    ).not.toContain("tracks picked");
  });

  it("omits the window note when every session is listed", () => {
    const html = renderToStaticMarkup(<AgentHistoryCard sessions={tenSessions} totalCount={10} isLoading={false} />);

    expect(html).toContain('<span class="aid-count-badge">10</span>');
    expect(html).not.toContain("most recent of");
  });

  describe("a history you can act on (#2751)", () => {
    const withTracks = (index: number, extra: Partial<AgentSession> = {}): AgentSession => ({
      ...session(),
      id: `s-${index}`,
      ...extra,
    });

    it("shows the 3 most recent sessions, with See all for the rest", () => {
      const html = renderToStaticMarkup(<AgentHistoryCard sessions={tenSessions} totalCount={10} isLoading={false} />);
      expect(HISTORY_PREVIEW_COUNT).toBe(3);
      expect(html.match(/data-testid="agent-history-item"/g)).toHaveLength(3);
      expect(html).toContain("See all 10");
      expect(html).toContain('aria-expanded="false"');
      const few = renderToStaticMarkup(
        <AgentHistoryCard sessions={tenSessions.slice(0, 3)} totalCount={3} isLoading={false} />,
      );
      expect(few).not.toContain("See all");
    });

    it("leads each row with a cover, a readable title and the track count", () => {
      const html = renderToStaticMarkup(
        <AgentHistoryCard
          sessions={[withTracks(1, { filters: { presetName: "Focus", genres: ["Lo-fi"], moods: [], explicit: false } })]}
          totalCount={1}
          isLoading={false}
        />,
      );
      expect(html).toContain("aid-history-cover");
      expect(html).toContain('<span class="aid-history-title">Focus</span>');
      expect(html).toContain("1 track");
    });

    it("shows listening time, and leaves it out when unknown instead of <1m", () => {
      const listened = renderToStaticMarkup(
        <AgentHistoryCard sessions={[withTracks(1, { listenedMs: 24 * 60_000 })]} totalCount={1} isLoading={false} />,
      );
      expect(listened).toContain("24m listened");
      const unknown = renderToStaticMarkup(
        <AgentHistoryCard sessions={[withTracks(1, { listenedMs: null })]} totalCount={1} isLoading={false} />,
      );
      expect(unknown).not.toContain("listened");
      expect(unknown).not.toContain("&lt;1m");
    });

    it("offers Play again only where the panel has a plan, never on a live session", () => {
      const playAgainFor = () => () => undefined;
      const html = renderToStaticMarkup(
        <AgentHistoryCard sessions={[withTracks(1)]} totalCount={1} isLoading={false} playAgainFor={playAgainFor} />,
      );
      expect(html).toContain("Play again");
      expect(html).toContain('aria-label="Play again: AI DJ session"');
      const live = renderToStaticMarkup(
        <AgentHistoryCard sessions={[withTracks(1, { endedAt: null })]} totalCount={1} isLoading={false} playAgainFor={playAgainFor} />,
      );
      expect(live).not.toContain("Play again");
      expect(live).toContain('aid-live-badge">Live');
      const none = renderToStaticMarkup(
        <AgentHistoryCard sessions={[withTracks(1)]} totalCount={1} isLoading={false} playAgainFor={() => null} />,
      );
      expect(none).not.toContain("Play again");
    });

    it("offers Save as playlist only for a session with tracks", () => {
      expect(
        renderToStaticMarkup(<AgentHistoryCard sessions={[withTracks(1)]} totalCount={1} isLoading={false} />),
      ).toContain("Save as playlist");
      expect(
        renderToStaticMarkup(<AgentHistoryCard sessions={[emptySession(1)]} totalCount={1} isLoading={false} />),
      ).not.toContain("Save as playlist");
    });

    it("names, orders and formats what the row shows", () => {
      expect(sessionTitle(null, t)).toBe("AI DJ session");
      expect(sessionTitle({ presetName: "Zen", genres: [], moods: [], explicit: false }, t)).toBe("Calm");
      expect(sessionTitle({ genres: ["House"], moods: [], explicit: false }, t)).toBe("House");
      expect(sessionTitle({ genres: [], moods: [], explicit: false, myMix: true } as AgentSessionFilters, t)).toBe("My Mix");
      expect(sessionTitle({ genres: [], moods: [], explicit: false }, t)).toBe("Saved taste");
      expect(sessionTrackIds(withTracks(1))).toEqual(["t-1"]);
      expect(sessionTrackIds(withTracks(1, { mixTrackIds: ["m-2", "m-1", "m-2"] }))).toEqual(["m-2", "m-1"]);
      expect(sessionPlaylistName(withTracks(1, { filters: { presetName: "Focus", genres: [], moods: [], explicit: false } }), "en", t)).toBe(
        "AI DJ: Focus (Oct 2)",
      );
      expect(formatListened(null, t)).toBeNull();
      expect(formatListened(0, t)).toBeNull();
      expect(formatListened(30_000, t)).toBe("Under a minute listened");
      expect(formatListened(95 * 60_000, t)).toBe("1h 35m listened");
    });
  });

  describe("session filters (#2096)", () => {
    const render = (filters?: AgentSessionFilters | null) =>
      renderToStaticMarkup(
        <AgentHistoryCard sessions={[{ ...emptySession(1), filters }]} totalCount={1} isLoading={false} />,
      );

    it("shows the preset, genres, energy and tempo under the date", () => {
      const html = render({
        presetName: "Night Drive",
        genres: ["Trap", "Soul"],
        moods: ["dark"],
        energy: "high",
        tempoBpm: { min: 90, max: 110 },
        explicit: false,
      });

      expect(html).toContain('<strong class="aid-history-filters-preset">Night Drive</strong>');
      expect(html).toContain("Trap \u00B7 Soul");
      expect(html).toContain("dark");
      expect(html).toContain("High energy");
      expect(html).toContain("90\u2013110 BPM");
      expect(html).toContain('title="Night Drive \u00B7 Trap \u00B7 Soul \u00B7 dark \u00B7 High energy \u00B7 90\u2013110 BPM"');
      expect(html.indexOf("aid-history-meta")).toBeLessThan(html.indexOf("aid-history-filters"));
      expect(html).not.toContain("Explicit on");
    });

    it("shows the plain label for every session recorded under an old starter name or intent id (#2249)", () => {
      const expected: Record<string, string> = {
        "Neural Flow": "Focus",
        "Pulse Raid": "High energy",
        "Liquid Sky": "Chill",
        "Abyss Shift": "Dark",
        "Static Calm": "Calm",
        Focus: "Focus",
        Hype: "High energy",
        Chill: "Chill",
        Dark: "Dark",
        Zen: "Calm",
      };
      expect(LEGACY_PRESET_NAMES.map(([stored]) => stored).sort()).toEqual(Object.keys(expected).sort());
      for (const [stored, label] of Object.entries(expected)) {
        const html = render({ presetName: stored, genres: [], moods: [], explicit: false });
        expect([stored, html.includes(`>${label}</strong>`)]).toEqual([stored, true]);
        if (stored !== label) expect([stored, html.includes(stored)]).toEqual([stored, false]);
      }
    });

    it("leaves names that never changed as recorded", () => {
      expect(render({ presetName: "Afrobeats & Amapiano", genres: [], moods: [], explicit: false })).toContain(
        "Afrobeats &amp; Amapiano",
      );
    });

    it("describes open-ended tempo ranges", () => {
      expect(render({ genres: ["House"], moods: [], tempoBpm: { min: 120, max: null }, explicit: false })).toContain(
        "from 120 BPM",
      );
      expect(render({ genres: ["House"], moods: [], tempoBpm: { min: null, max: 100 }, explicit: false })).toContain(
        "up to 100 BPM",
      );
    });

    it("labels My Mix sessions", () => {
      expect(render({ genres: [], moods: [], myMix: true, explicit: false })).toContain("My Mix");
    });

    it("shows Explicit on only when explicit is true", () => {
      expect(render({ genres: ["Rap"], moods: [], explicit: true })).toContain("Explicit on");
      expect(render({ genres: ["Rap"], moods: [], explicit: false })).not.toContain("Explicit");
    });

    it("falls back to Saved taste when no filter was chosen", () => {
      expect(render({ genres: [], moods: [], explicit: false })).toContain("Saved taste");
      const withExplicit = render({ genres: [], moods: [], explicit: true });
      expect(withExplicit).toContain("Saved taste");
      expect(withExplicit).toContain("Explicit on");
    });

    it("shows what the session was seeded from, as stored (#2244)", () => {
      const html = render({
        genres: [],
        moods: [],
        explicit: false,
        seed: { kind: "playlist", label: "Late night" },
      });
      expect(html).toContain("From playlist: Late night");
      expect(html).not.toContain("Saved taste");
    });

    it("renders nothing for older sessions without filters", () => {
      expect(render(null)).not.toContain("aid-history-filters");
      expect(render(undefined)).not.toContain("aid-history-filters");
      expect(render(null)).not.toContain("Saved taste");
    });
  });
});

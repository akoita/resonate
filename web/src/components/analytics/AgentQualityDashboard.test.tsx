import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AgentQualityDashboard, { ArtistVoiceSection, AssistantsSection, CatalogGenreCoverageSection, DjConversationSection, SessionQualitySection } from "./AgentQualityDashboard";
import type { AgentQualityDashboard as AgentQualityDashboardData } from "../../lib/api";

describe("AgentQualityDashboard", () => {
  it("renders a loading state", () => {
    const html = renderToStaticMarkup(
      <AgentQualityDashboard status="loading" days={30} onDaysChange={() => {}} />,
    );

    expect(html).toContain("Recommendation Quality");
    expect(html).toContain("Loading AI DJ quality metrics");
  });

  it("renders restricted operator state", () => {
    const html = renderToStaticMarkup(
      <AgentQualityDashboard status="forbidden" days={30} onDaysChange={() => {}} />,
    );

    expect(html).toContain("AI DJ quality metrics are restricted");
  });

  it("renders aggregate quality metrics and privacy boundary", () => {
    const html = renderToStaticMarkup(
      <AgentQualityDashboard status="ready" days={30} data={dashboard} onDaysChange={() => {}} />,
    );

    expect(html).toContain("BigQueryFactTable");
    expect(html).toContain("Acceptance");
    expect(html).toContain("68%");
    expect(html).toContain("First-pick skip");
    expect(html).toContain("Neural Flow");
    expect(html).toContain("Version Freshness");
    expect(html).toContain("baseline/v1");
    expect(html).toContain("actor ids");
  });

  describe("session quality (#2753)", () => {
    const quality = {
      summary: {
        sessionsStarted: 4,
        firstTrackSamples: 4,
        medianMsToFirstTrack: 1_850,
        djTracksStarted: 40,
        earlySkips: 6,
        earlySkipRate: 0.15,
        notThisTaps: 3,
        notThisPerSession: 0.75,
      },
      weekly: [
        { weekStart: "2026-11-23", sessionsStarted: 3, firstTrackSamples: 3, medianMsToFirstTrack: 2_400, djTracksStarted: 30, earlySkips: 6, earlySkipRate: 0.2, notThisTaps: 3, notThisPerSession: 1 },
        { weekStart: "2026-11-30", sessionsStarted: 1, firstTrackSamples: 1, medianMsToFirstTrack: 900, djTracksStarted: 10, earlySkips: 0, earlySkipRate: 0, notThisTaps: 0, notThisPerSession: 0 },
      ],
    };

    it("shows the three numbers and a weekly trend", () => {
      const html = renderToStaticMarkup(<SessionQualitySection quality={quality} />);
      expect(html).toContain("Session Quality");
      expect(html).toContain("Time to first track");
      expect(html).toContain("1.9 s");
      expect(html).toContain("median of 4 starts");
      expect(html).toContain("Skipped in 30 s");
      expect(html).toContain("15%");
      expect(html).toContain("6 of 40 DJ tracks");
      expect(html).toContain("Not this");
      expect(html).toContain("0.75 per session");
      expect(html).toContain("Nov 23");
      expect(html).toContain("Nov 30");
      expect(html).toContain("2.4 s");
    });

    it("shows a dash, not zero, for a number with no data", () => {
      const html = renderToStaticMarkup(
        <SessionQualitySection
          quality={{
            summary: { ...quality.summary, medianMsToFirstTrack: null, earlySkipRate: null, notThisPerSession: null },
            weekly: [],
          }}
        />,
      );
      expect(html).toContain("\u2013");
      expect(html).toContain("No AI DJ sessions in this window.");
      expect(html).toContain("no sessions");
    });

    it("is part of the ready dashboard when the backend sends it", () => {
      const html = renderToStaticMarkup(
        <AgentQualityDashboard status="ready" days={30} data={{ ...dashboard, sessionQuality: quality }} onDaysChange={() => {}} />,
      );
      expect(html).toContain('data-testid="agent-session-quality"');
      expect(
        renderToStaticMarkup(<AgentQualityDashboard status="ready" days={30} data={dashboard} onDaysChange={() => {}} />),
      ).not.toContain("agent-session-quality");
    });
  });

  describe("talking to the DJ (#2776)", () => {
    const conversation = {
      steer: { applied: 10, notUnderstood: 2, nothingFits: 1, undone: 1, withPlays: 8, succeeded: 6, successRate: 0.75 },
      askDj: {
        sentences: 20,
        byIntent: { start: 3, steer: 4, ask: 9, playlist: 1, remember: 1, unclear: 2 },
        byRouteOutcome: { rules: 15, off: 1, model: 2, cache: 1, limit: 0, fallback: 1 },
        modelAttempts: 3,
        fallbackShare: 1 / 3,
        limitHits: 0,
        answers: 9,
        groundedAnswers: 9,
        groundedRate: 1,
      },
    };

    it("shows steer success, fallback share, limits and grounding", () => {
      const html = renderToStaticMarkup(<DjConversationSection quality={conversation} />);
      expect(html).toContain("Talking to the DJ");
      expect(html).toContain("Steer success");
      expect(html).toContain("75%");
      expect(html).toContain("6 of 8 steers led to a full play or save within 3 picks");
      expect(html).toContain("2 not understood, 1 nothing fitted, 1 undone");
      expect(html).toContain("33%");
      expect(html).toContain("3 model calls, 0 budget limits hit");
      expect(html).toContain("100%");
      expect(html).toContain("9 of 9 answers cite every fact");
      expect(html).toContain("Model failed, rules kept");
      expect(html).toContain("Questions");
    });

    it("shows dashes with no data, and only when the backend sends it", () => {
      const html = renderToStaticMarkup(
        <DjConversationSection
          quality={{
            steer: { ...conversation.steer, withPlays: 0, succeeded: 0, successRate: null },
            askDj: { ...conversation.askDj, sentences: 0, fallbackShare: null, groundedRate: null },
          }}
        />,
      );
      expect(html).toContain("\u2013");
      expect(html).toContain("Nobody asked the DJ anything in this window.");
      expect(
        renderToStaticMarkup(<AgentQualityDashboard status="ready" days={30} data={{ ...dashboard, djConversation: conversation }} onDaysChange={() => {}} />),
      ).toContain('data-testid="agent-dj-conversation"');
      expect(renderToStaticMarkup(<AgentQualityDashboard status="ready" days={30} data={dashboard} onDaysChange={() => {}} />)).not.toContain(
        "agent-dj-conversation",
      );
    });
  });

  it("renders an empty aggregate state without fake metrics", () => {
    const html = renderToStaticMarkup(
      <AgentQualityDashboard
        status="ready"
        days={30}
        data={{
          ...dashboard,
          summary: {
            ...dashboard.summary,
            sessionsStarted: 0,
            acceptedPicks: 0,
            acceptanceRate: 0,
          },
          intentBreakdown: [],
          strategyBreakdown: [],
          tasteSourceBreakdown: [],
          versionBreakdown: [],
          qualityOverTime: [],
          meta: {
            ...dashboard.meta,
            isEmpty: true,
            freshness: { asOf: null, lagSeconds: null },
          },
        }}
        onDaysChange={() => {}}
      />,
    );

    expect(html).toContain("No AI DJ quality events in this window");
    expect(html).not.toContain("68%");
  });
});

const dashboard: AgentQualityDashboardData = {
  summary: {
    days: 30,
    sessionsStarted: 42,
    sessionsStopped: 38,
    intentSelections: 55,
    nextPickRequests: 100,
    acceptedPicks: 68,
    playbackCompletions: 50,
    firstPickSkips: 9,
    firstPickOutcomes: 50,
    saves: 12,
    playlistAdds: 7,
    purchases: 5,
    purchaseUsd: 24.5,
    averageSessionDurationMs: 540000,
    acceptanceRate: 0.68,
    firstPickSkipRate: 0.18,
    completionRate: 0.7353,
    saveRate: 0.1765,
    playlistAddRate: 0.1029,
    purchaseRate: 0.0735,
  },
  intentBreakdown: [
    {
      key: "focus",
      label: "Neural Flow",
      sessionsStarted: 20,
      nextPickRequests: 50,
      acceptedPicks: 37,
      acceptanceRate: 0.74,
      completionRate: 0.8,
      saveRate: 0.2,
      purchaseRate: 0.08,
      averageSessionDurationMs: 600000,
    },
  ],
  strategyBreakdown: [
    {
      key: "model-assisted",
      label: "Model Assisted",
      sessionsStarted: 42,
      nextPickRequests: 100,
      acceptedPicks: 68,
      acceptanceRate: 0.68,
      completionRate: 0.74,
      saveRate: 0.18,
      purchaseRate: 0.07,
      averageSessionDurationMs: 540000,
    },
  ],
  tasteSourceBreakdown: [],
  versionBreakdown: [
    {
      key: "baseline/v1",
      label: "baseline/v1",
      sessionsStarted: 42,
      nextPickRequests: 100,
      acceptedPicks: 68,
      acceptanceRate: 0.68,
      completionRate: 0.74,
      saveRate: 0.18,
      purchaseRate: 0.07,
      averageSessionDurationMs: 540000,
    },
  ],
  qualityOverTime: [
    {
      date: "2026-05-25",
      sessionsStarted: 12,
      nextPickRequests: 40,
      acceptedPicks: 25,
      completions: 18,
      saves: 6,
      purchases: 2,
    },
  ],
  privacy: {
    aggregation: "event-level aggregate metrics only",
    excludes: ["raw listener history", "actor ids", "wallet addresses", "per-user drilldowns"],
  },
  meta: {
    source: "bigquery",
    generatedAt: "2026-05-27T12:00:00.000Z",
    timeWindow: {
      from: "2026-04-27T12:00:00.000Z",
      to: "2026-05-27T12:00:00.000Z",
      days: 30,
    },
    freshness: {
      asOf: "2026-05-27T10:00:00.000Z",
      lagSeconds: 7200,
    },
    isEmpty: false,
    cache: {
      hit: false,
      ttlSeconds: 60,
    },
  },
};

describe("CatalogGenreCoverageSection (#2777)", () => {
  const counts = { tracks: 0, untagged: 0, noFamily: 0, genericOnly: 0, knownFamily: 0, noFamilyShare: null, noOrGenericShare: null };
  const report = {
    schemaVersion: "descriptor-coverage/v1" as const,
    generatedAt: "2026-12-01T12:00:00.000Z",
    total: { tracks: 22, untagged: 2, noFamily: 2, genericOnly: 3, knownFamily: 15, noFamilyShare: 0.1, noOrGenericShare: 0.25 },
    bySource: [
      { ...counts, source: "direct_upload", tracks: 20, untagged: 2, noFamily: 2, genericOnly: 3, knownFamily: 13 },
      { ...counts, source: "unknown", tracks: 2, knownFamily: 2 },
    ],
    trigger: { threshold: 0.05, noFamilyAboveThreshold: true, noOrGenericAboveThreshold: true },
  };

  it("shows the shares, the spike's threshold and each source in plain words", () => {
    const html = renderToStaticMarkup(<CatalogGenreCoverageSection report={report} />);
    expect(html).toContain("Catalog genre coverage");
    expect(html).toContain("22 playable tracks");
    expect(html).toContain("2 of 20 tagged tracks");
    expect(html).toContain("first condition is met");
    expect(html).toContain("Artist uploads");
    expect(html).toContain("No source recorded");
  });

  it("says the spike stays closed under the threshold, and when nothing is tagged", () => {
    const under = renderToStaticMarkup(
      <CatalogGenreCoverageSection report={{ ...report, trigger: { ...report.trigger, noFamilyAboveThreshold: false } }} />,
    );
    expect(under).toContain("stays closed");
    const none = renderToStaticMarkup(
      <CatalogGenreCoverageSection report={{ ...report, total: { ...counts, tracks: 3, untagged: 3 }, bySource: [] }} />,
    );
    expect(none).toContain("No playable track has a descriptor yet");
  });

  describe("ArtistVoiceSection (#2799)", () => {
    const quality = {
      status: "ok" as const,
      catalog: { playableTracks: 40, withNote: 10, withIntro: 4, notesAssisted: 3, notesByHand: 7, noteShare: 0.25, introShare: 0.1 },
      intros: { finished: 3, skipped: 1, failed: 1, skipRate: 0.25, sessionsWithIntro: 4, turnedOff: 1, turnedOn: 0, turnedOffShare: 0.25 },
    };

    it("shows note and intro coverage, skips and intros turned off", () => {
      const html = renderToStaticMarkup(<ArtistVoiceSection quality={quality} />);
      expect(html).toContain("Artists inside the DJ");
      expect(html).toContain("10 of 40 playable tracks; 3 started from a suggested draft, 7 written by hand");
      expect(html).toContain("4 of 40 playable tracks, recorded by the artist");
      expect(html).toContain("1 skipped, 3 played through, 1 failed to play");
      expect(html).toContain("against 4 browser sessions that heard an intro");
      expect(html).not.toContain("No artist notes");
    });

    it("shows empty and unavailable states", () => {
      const empty = renderToStaticMarkup(
        <ArtistVoiceSection
          quality={{
            status: "no_data",
            catalog: { playableTracks: 0, withNote: 0, withIntro: 0, notesAssisted: 0, notesByHand: 0, noteShare: null, introShare: null },
            intros: { finished: 0, skipped: 0, failed: 0, skipRate: null, sessionsWithIntro: 0, turnedOff: 0, turnedOn: 0, turnedOffShare: null },
          }}
        />,
      );
      expect(empty).toContain("No artist notes, intros or intro plays yet.");
      expect(empty).toContain("\u2013");
      const unavailable = renderToStaticMarkup(<ArtistVoiceSection quality={{ ...quality, status: "unavailable" }} />);
      expect(unavailable).toContain("Catalog counts could not be loaded");
    });
  });
  describe("AssistantsSection (#2812)", () => {
    const base = {
      connectedAssistants: 3,
      listenersWithAssistant: 2,
      toolCalls: [
        { tool: "catalog.search", calls: 12, errors: 0 },
        { tool: "playback.play", calls: 4, errors: 1 },
      ],
      plays: { requested: 3, passed: 1, pending: 1, failed: 1 },
      saves: 2,
      follows: 1,
      playlistsCreated: 1,
      payout: { countable: 20, heldAssistantPlays: 2, checkedAssistantPlays: 1 },
    };

    it("shows plays, the payout hold and tool calls as counts", () => {
      const html = renderToStaticMarkup(<AssistantsSection quality={{ status: "ok", ...base }} />);
      expect(html).toContain("Resonate inside assistants");
      expect(html).toContain("3 connected · 2 listeners");
      expect(html).toContain("1 confirmed by the listener, 1 waiting, 1 declined or not played");
      expect(html).toContain("1 checked plays count among 20 countable plays");
      expect(html).toContain("2 tracks saved, 1 artists followed, 1 playlists made");
      expect(html).toContain("catalog.search");
    });

    it("shows empty and unavailable states", () => {
      const empty = renderToStaticMarkup(<AssistantsSection quality={{ status: "no_data", ...base, toolCalls: [] }} />);
      expect(empty).toContain("No listener has connected an assistant yet.");
      const down = renderToStaticMarkup(<AssistantsSection quality={{ status: "unavailable", ...base }} />);
      expect(down).toContain("Assistant numbers could not be loaded.");
      expect(down).not.toContain("Plays asked for");
    });
  });
});

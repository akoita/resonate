import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetTasteMemory as resetTasteMemoryApi,
  type ListeningLane,
  type TasteMemoryResponse,
  type TasteSignalControl,
} from "../../lib/api";

vi.mock("../../lib/api", () => ({
  DECLARED_TEXT_EDIT_SOURCE: "declared_text_edit",
  getTasteMemory: vi.fn(),
  removeTasteSignalControl: vi.fn(),
  resetTasteMemory: vi.fn(),
  updateTasteMemorySettings: vi.fn(),
  upsertTasteSignalControl: vi.fn(),
  applyTasteEdits: vi.fn(),
  previewTasteEdits: vi.fn(),
}));
vi.mock("../../lib/productAnalytics", () => ({ recordProductAnalytics: vi.fn() }));

import TasteMemorySettingsPanel, {
  filterGenericTasteControls,
  ListeningLaneSection,
  resetTasteMemoryState,
  TasteSignalControlList,
  TasteMemorySummary,
  tasteDriftOf,
} from "./TasteMemorySettingsPanel";
import TasteDriftHint from "./TasteDriftHint";

const settings: TasteMemoryResponse["settings"] = {
  socialMatchingEnabled: false,
  citySceneDiscoveryEnabled: false,
  agentPlaybackTrainingEnabled: true,
  recommendationExplanationPreference: "balanced",
  resetAt: null,
};

const legacySummary: TasteMemoryResponse["summary"] = {
  favoredGenres: ["Soul"],
  favoredMoods: ["Warm"],
  favoredArtists: ["Felicia Angels"],
  recentIntents: [],
  noveltyPattern: "Balanced discovery",
  commercePreference: "Listening first",
  explanationPreference: "balanced",
};

function memory(summary: TasteMemoryResponse["summary"] = legacySummary): TasteMemoryResponse {
  return {
    schemaVersion: "listener-taste-memory/v1",
    settings,
    summary,
    controls: [],
    privacy: {
      socialMatching: "disabled",
      citySceneDiscovery: "disabled",
      agentPlaybackTraining: "enabled",
      notes: [],
    },
  };
}

const laneId = "lane_0123456789abcdef0123456789abcdef";
const listeningLane: ListeningLane = {
  id: laneId,
  label: "Soul · Warm",
  genreWeights: { Soul: 0.8 },
  moodWeights: { Warm: 0.7 },
  strength: 0.9,
  contexts: {
    "night:weekend": 0.3,
    "evening:weekday": 0.8,
  },
  energyBand: "medium",
  hidden: true,
};

const laneControl: TasteSignalControl = {
  id: "control-hidden-lane",
  signalType: "lane",
  value: laneId,
  action: "hidden",
  source: "settings",
  createdAt: "2026-10-03T10:00:00.000Z",
};

const declaredControl: TasteSignalControl = {
  id: "control-declared-jazz",
  signalType: "genre",
  value: "Jazz",
  action: "boosted",
  source: "declared_text_edit",
  createdAt: "2026-10-03T10:00:00.000Z",
};

describe("TasteMemorySettingsPanel", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders a legacy response without optional energy, tempo, or context fields", () => {
    const html = renderToStaticMarkup(<TasteMemorySummary summary={legacySummary} />);

    expect(html).toContain("Soul");
    expect(html).toContain("Warm");
    expect(html).toContain("Felicia Angels");
    expect(html).toContain("Energy");
    expect(html).toContain("Tempo");
    expect(html.match(/Not enough signal yet/g)).toHaveLength(3);
    expect(html).not.toContain("undefined");
    expect(html).not.toContain("<span>Evenings · weekdays</span>");
  });

  it("renders plain energy and tempo labels with bounded context summaries", () => {
    const contexts = Array.from({ length: 9 }, (_, index) => ({
      localHourBucket: index === 8 ? "morning" as const : "evening" as const,
      weekdayKind: index === 8 ? "weekend" as const : "weekday" as const,
      favoredGenres: index === 0 ? ["Genre 1", "Genre 2", "Genre 3", "Genre 4", "Genre 5", "Hidden genre"] : ["Soul"],
      favoredMoods: index === 0 ? ["Mood 1", "Mood 2", "Mood 3", "Mood 4", "Mood 5", "Hidden mood"] : ["Warm"],
    }));
    const html = renderToStaticMarkup(
      <TasteMemorySummary
        summary={{
          ...legacySummary,
          favoredEnergyBands: ["low", "high"],
          favoredTempoBands: ["slow", "mid", "fast"],
          contexts,
        }}
      />,
    );

    expect(html).toContain("Low, High");
    expect(html).toContain("Slow, Medium, Fast");
    expect(html).toContain("Evenings · weekdays");
    expect(html).toContain("Genres: Genre 1, Genre 2, Genre 3, Genre 4, Genre 5");
    expect(html).toContain("Moods: Mood 1, Mood 2, Mood 3, Mood 4, Mood 5");
    expect(html).not.toContain("Hidden genre");
    expect(html).not.toContain("Hidden mood");
    expect(html).not.toContain("Mornings · weekends");
  });

  it("renders lane catalog labels and coarse context without exposing opaque IDs", () => {
    const html = renderToStaticMarkup(
      <ListeningLaneSection
        lanes={[listeningLane]}
        controls={[laneControl]}
        saving={false}
        onHide={vi.fn()}
        onRestore={vi.fn()}
      />,
    );

    expect(html).toContain("Your listening lanes");
    expect(html).toContain("Soul · Warm");
    expect(html).toContain("Weekday evenings");
    expect(html).toContain("Weekend nights");
    expect(html).toContain("Typical energy: Medium");
    expect(html).toContain("Restore to mixes");
    expect(html).toContain("My Mix in the AI DJ");
    expect(html).not.toContain(laneId);
  });

  it("falls back to generic guidance when an older server sends no reason", () => {
    const html = renderToStaticMarkup(
      <ListeningLaneSection lanes={[]} controls={[]} saving={false} onHide={vi.fn()} onRestore={vi.fn()} />,
    );

    expect(html).toContain("Play and keep a few more sessions to unlock My Mix.");
    expect(html).toContain('data-reason="unknown"');
  });

  it.each([
    ["no_signals", "Play some music and save, finish or skip a few tracks to start building My Mix."],
    ["too_few_sessions", "Play and keep a few more sessions to unlock My Mix."],
    ["evidence_decayed", "Your listening has gone quiet lately."],
    ["unknown_genres", "Your recent plays have no genre My Mix can group yet."],
  ] as const)("says why there are no lanes for %s (#2270)", (reason, copy) => {
    const html = renderToStaticMarkup(
      <ListeningLaneSection
        lanes={[]}
        emptyReason={reason}
        controls={[]}
        saving={false}
        onHide={vi.fn()}
        onRestore={vi.fn()}
      />,
    );

    expect(html).toContain(copy);
    expect(html).toContain(`data-reason="${reason}"`);
    expect(html).not.toContain("could not load");
  });

  it("does not show the empty sentence once there are lanes", () => {
    const html = renderToStaticMarkup(
      <ListeningLaneSection
        lanes={[listeningLane]}
        emptyReason="too_few_sessions"
        controls={[]}
        saving={false}
        onHide={vi.fn()}
        onRestore={vi.fn()}
      />,
    );

    expect(html).not.toContain("listening-lanes-empty");
  });

  it("keeps lane controls out of the generic editor and gives orphan hides a safe restore row", () => {
    const orphanId = "lane_fedcba9876543210fedcba9876543210";
    const orphanControl = { ...laneControl, id: "orphan-lane-control", value: orphanId };
    const controls = [laneControl, orphanControl, declaredControl];
    const visibleControls = filterGenericTasteControls(controls, [listeningLane]);
    const html = renderToStaticMarkup(
      <TasteSignalControlList controls={visibleControls} savingKey={null} onRestore={vi.fn()} />,
    );

    expect(visibleControls).toEqual([orphanControl, declaredControl]);
    expect(html).toContain("Hidden listening lane");
    expect(html).toContain('aria-label="Restore hidden listening lane"');
    expect(html).toContain("Jazz");
    expect(html).not.toContain(laneId);
    expect(html).not.toContain(orphanId);
  });

  it("clears every taste dimension after the mocked reset API succeeds", async () => {
    const populatedSummary: TasteMemoryResponse["summary"] = {
      ...legacySummary,
      favoredEnergyBands: ["low"],
      favoredTempoBands: ["mid"],
      contexts: [{
        localHourBucket: "evening",
        weekdayKind: "weekday",
        favoredGenres: ["Soul"],
        favoredMoods: ["Warm"],
      }],
      listeningLanes: [listeningLane],
    };
    const populatedMemory: TasteMemoryResponse = {
      ...memory(populatedSummary),
      controls: [declaredControl, laneControl],
    };
    const resetSettings = { ...settings, resetAt: "2026-10-03T10:00:00.000Z" };
    vi.mocked(resetTasteMemoryApi).mockResolvedValueOnce(resetSettings);
    const setMemory = vi.fn();

    const updatedMemory = await resetTasteMemoryState({
      token: "listener-token",
      memory: populatedMemory,
      setMemory,
    });

    expect(resetTasteMemoryApi).toHaveBeenCalledWith("listener-token");
    expect(setMemory).toHaveBeenCalledWith(updatedMemory);
    expect(updatedMemory.settings).toEqual(resetSettings);
    expect(updatedMemory.summary).toMatchObject({
      favoredGenres: [],
      favoredMoods: [],
      favoredArtists: [],
      favoredEnergyBands: [],
      favoredTempoBands: [],
      contexts: [],
      listeningLanes: [],
      listeningLanesEmptyReason: "no_signals",
      recentIntents: [],
      noveltyPattern: "Balanced discovery",
      commercePreference: "Listening first",
    });
    expect(updatedMemory.controls).toEqual([declaredControl]);
  });

  it("shows the drift hint with stale and listening values and keeps changes behind a confirmation", () => {
    const drift = {
      staleBoosts: [
        { controlId: declaredControl.id, signalType: "genre" as const, value: "Jazz", boostedAt: "2026-09-01T10:00:00.000Z" },
      ],
      listeningGenres: ["Techno"],
      listeningMoods: [],
    };
    const populated: TasteMemoryResponse = {
      ...memory({ ...legacySummary, tasteDrift: drift }),
      controls: [declaredControl],
    };
    const found = tasteDriftOf(populated.summary);
    expect(found).toEqual(drift);

    const onProposeMore = vi.fn();
    const onRemoveBoost = vi.fn();
    const html = renderToStaticMarkup(
      <TasteDriftHint
        drift={found!}
        controls={populated.controls}
        onProposeMore={onProposeMore}
        onRemoveBoost={onRemoveBoost}
      />,
    );
    expect(html).toContain("Your saved taste and your listening have drifted apart");
    expect(html).toContain("You asked for more Jazz,");
    expect(html).toContain("but lately you mostly play Techno.");
    expect(html).toContain("Show more Techno");
    expect(html).toContain("Remove the Jazz boost");
    expect(html).toContain("nothing is added until you apply");
    expect(onProposeMore).not.toHaveBeenCalled();
    expect(onRemoveBoost).not.toHaveBeenCalled();
  });

  it("words the hint honestly when there is no listening to point at, and caps the choices", () => {
    const boost = (id: string, value: string) => ({
      controlId: id,
      signalType: "genre" as const,
      value,
      boostedAt: "2026-09-01T10:00:00.000Z",
    });
    const controls = ["a", "b", "c"].map((id) => ({ ...declaredControl, id }));
    const html = renderToStaticMarkup(
      <TasteDriftHint
        drift={{
          staleBoosts: [boost("a", "Jazz"), boost("b", "Soul"), boost("c", "Folk")],
          listeningGenres: [],
          listeningMoods: [],
        }}
        controls={controls}
        onProposeMore={vi.fn()}
        onRemoveBoost={vi.fn()}
      />,
    );
    expect(html).toContain("You asked for more Jazz and Soul,");
    expect(html).toContain("but you haven\u2019t played much of it lately.");
    expect(html).not.toContain("Show more");
    expect(html).toContain("Remove the Jazz boost");
    expect(html).toContain("Remove the Soul boost");
    expect(html).not.toContain("Folk");
  });

  it("renders no hint when there is no drift, including on servers that omit it", () => {
    expect(tasteDriftOf(legacySummary)).toBeNull();
    expect(tasteDriftOf({ ...legacySummary, tasteDrift: null })).toBeNull();
    const html = renderToStaticMarkup(<TasteMemorySettingsPanel token={null} addToast={vi.fn()} />);
    expect(html).not.toContain("drifted apart");
  });

  it("keeps the training toggle label and explains playback and library learning consent", () => {
    const html = renderToStaticMarkup(
      <TasteMemorySettingsPanel token={null} addToast={vi.fn()} />,
    );

    expect(html).toContain("AI DJ playback trains taste");
    expect(html).toContain("Let your playback and library activity shape taste when analytics consent is enabled.");
  });

  it("offers AI-generated music as an opt-in, off by default", () => {
    const html = renderToStaticMarkup(<TasteMemorySettingsPanel token={null} addToast={vi.fn()} />);

    expect(html).toContain("Show AI-generated music");
    expect(html).toContain("Include fully AI-generated releases in Home and the catalog.");
    expect(html.split("Show AI-generated music")[1]).not.toMatch(/^[^>]*checked=""/);
  });
});

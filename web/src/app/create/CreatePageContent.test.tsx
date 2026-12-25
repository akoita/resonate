import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  GenerationQuoteResponse,
  GenerationVersionRecord,
  LyriaSongPlan,
} from "../../lib/api";
import type { GenerationResult, GenerationState } from "../../hooks/useGeneration";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("../../components/auth/AuthProvider", () => ({
  useAuth: () => ({ token: "test-jwt", status: "authenticated" }),
}));

vi.mock("../../components/auth/AuthGate", () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("../../components/ui/Toast", () => ({
  useToast: () => ({ addToast: vi.fn() }),
}));

const sampleSongPlan: LyriaSongPlan = {
  rawText: "[Intro] (0:00-0:15)\nWarm analog keys\n[Chorus] (0:15-0:45)\nBrass lift",
  lyrics: ["[Intro] (0:00-0:15)\nWarm analog keys"],
  sections: [
    {
      id: "intro-1",
      label: "Intro",
      startSeconds: 0,
      endSeconds: 15,
      timestampLabel: "0:00-0:15",
      summary: "Warm analog keys",
    },
    {
      id: "chorus-2",
      label: "Chorus",
      startSeconds: 15,
      endSeconds: 45,
      timestampLabel: "0:15-0:45",
      summary: "Brass lift",
    },
  ],
};

const sampleQuote: GenerationQuoteResponse = {
  provider: "lyria-4",
  durationSeconds: 240,
  costCents: 80,
  replayCostCents: 0,
  isEditTurn: false,
  targetSection: null,
  remainingBalanceCents: 200,
  sufficientBalance: true,
  aiDisclosureLevel: "ALL",
};

const sampleVersions: GenerationVersionRecord[] = [
  {
    releaseId: "rel-1",
    trackId: "track-v1",
    artistId: "artist-1",
    versionNumber: 1,
    parentTrackId: null,
    rootTrackId: "track-v1",
    provider: "lyria-4",
    title: "Funky synth bass",
    prompt: "Funky synth bass",
    negativePrompt: null,
    editInstruction: null,
    targetSection: null,
    songPlan: sampleSongPlan,
    durationSeconds: 60,
    costCents: 20,
    generatedAt: "2026-12-16T00:00:00.000Z",
    audioUri: "/catalog/releases/rel-1/tracks/track-v1/stream",
    aiDisclosureLevel: "ALL",
  },
  {
    releaseId: "rel-2",
    trackId: "track-v2",
    artistId: "artist-1",
    versionNumber: 2,
    parentTrackId: "track-v1",
    rootTrackId: "track-v1",
    provider: "lyria-4",
    title: "Funky synth bass",
    prompt: "Funky synth bass",
    negativePrompt: null,
    editInstruction: "Add bright horns",
    targetSection: "Chorus (0:15-0:45)",
    songPlan: sampleSongPlan,
    durationSeconds: 60,
    costCents: 20,
    generatedAt: "2026-12-16T00:05:00.000Z",
    audioUri: "/catalog/releases/rel-2/tracks/track-v2/stream",
    aiDisclosureLevel: "ALL",
  },
];

let mockedHookState: {
  state: GenerationState;
  result: GenerationResult | null;
  error: string | null;
  startGeneration: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
  restoreState: ReturnType<typeof vi.fn>;
} = {
  state: "idle",
  result: null,
  error: null,
  startGeneration: vi.fn(),
  reset: vi.fn(),
  restoreState: vi.fn(),
};

vi.mock("../../hooks/useGeneration", () => ({
  useGeneration: () => mockedHookState,
}));

import CreatePageContent from "./CreatePageContent";

describe("CreatePageContent (#2990 Lyria 4)", () => {
  it("never asks a listener for an artist profile (#3000)", () => {
    mockedHookState = { ...mockedHookState, state: "idle", result: null, error: null };
    const html = renderToStaticMarkup(<CreatePageContent />);
    expect(html).toContain("Generate Track");
    expect(html).not.toContain("artist profile");
  });

  it("renders Lyria 4 copy, durations up to 5 min, and preserves Made for fun, not for sale policy", () => {
    mockedHookState = {
      state: "idle",
      result: null,
      error: null,
      startGeneration: vi.fn(),
      reset: vi.fn(),
      restoreState: vi.fn(),
    };

    const html = renderToStaticMarkup(<CreatePageContent />);

    expect(html).toContain("Lyria 4 will plan, generate, and refine tracks up to 5 minutes");
    expect(html).toContain("Made for fun, not for sale");
    for (const label of ["30s", "1 min", "2 min", "3 min", "4 min", "5 min"]) {
      expect(html).toContain(label);
    }
    expect(sampleQuote.replayCostCents).toBe(0);
    expect(sampleVersions).toHaveLength(2);
  });

  it("renders Song Plan & Section Selector, Fully AI-generated badge, and Refine edit form on completed tracks", () => {
    mockedHookState = {
      state: "complete",
      result: {
        trackId: "track-v2",
        releaseId: "rel-2",
        provider: "lyria-4",
        songPlan: sampleSongPlan,
        parentTrackId: "track-v1",
        rootTrackId: "track-v1",
        versionNumber: 2,
        editInstruction: "Add bright horns",
        targetSection: "Chorus (0:15-0:45)",
        durationSeconds: 60,
        costCents: 20,
      },
      error: null,
      startGeneration: vi.fn(),
      reset: vi.fn(),
      restoreState: vi.fn(),
    };

    const html = renderToStaticMarkup(<CreatePageContent />);

    expect(html).toContain("Track Generated");
    expect(html).toContain("Lyria 4");
    expect(html).toContain("Fully AI-generated · Not for sale");
    expect(html).toContain("Song Plan &amp; Section Selector");
    expect(html).toContain("Whole track");
    expect(html).toContain("Intro · 0:00-0:15");
    expect(html).toContain("Chorus · 0:15-0:45");
    expect(html).toContain("Apply Edit (New Version)");
    expect(html).toContain("Save to Library");
    expect(html).toContain("Send to Demucs");
  });
});

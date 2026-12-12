import { describe, expect, it } from "vitest";
import {
  MOOD_CENTER,
  PLAY_VIBES,
  SURPRISE_HISTORY_LIMIT,
  initialStudioView,
  mixPeaks,
  moodDrumGainDb,
  moodFromMaster,
  moodLabel,
  moodMaster,
  readStudioView,
  rollSurprise,
  seededRandom,
  suggestedVibe,
  surpriseHistoryAfter,
  surpriseLabel,
  writeStudioView,
  type SurpriseRoll,
} from "./remixPlay";
import { REMIX_FX_MASTER_RANGES } from "./remixFx";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe("studio view preference (#2944)", () => {
  it("defaults to Play, or Studio for people with Pro mode on", () => {
    expect(initialStudioView({ stored: null, proMode: false })).toBe("play");
    expect(initialStudioView({ stored: null, proMode: true })).toBe("studio");
    expect(initialStudioView({ stored: "play", proMode: true })).toBe("play");
  });

  it("remembers the choice and ignores corrupt values", () => {
    const storage = memoryStorage();
    expect(readStudioView(storage)).toBeNull();
    writeStudioView("studio", storage);
    expect(readStudioView(storage)).toBe("studio");
    expect(readStudioView(memoryStorage({ "resonate.remixStudio.view": "pro" }))).toBeNull();
  });

  it("fails silently without storage", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(readStudioView(broken)).toBeNull();
    expect(() => writeStudioView("play", broken)).not.toThrow();
  });
});

describe("suggestedVibe", () => {
  it("slows fast songs, speeds up slow ones, lo-fis the middle", () => {
    expect(suggestedVibe(128)).toBe("slowed_reverb");
    expect(suggestedVibe(80)).toBe("sped_up");
    expect(suggestedVibe(100)).toBe("lofi");
    expect(suggestedVibe(null)).toBe("slowed_reverb");
    expect(suggestedVibe(Number.NaN)).toBe("slowed_reverb");
  });

  it("never suggests No effects", () => {
    expect(PLAY_VIBES.some((vibe) => vibe.id === "none")).toBe(false);
  });
});

describe("mood pad (#2945)", () => {
  it("leaves the song untouched at the centre", () => {
    expect(moodMaster(MOOD_CENTER)).toEqual({ speed: 1, tone: 0, warmth: 0, space: 0 });
    expect(moodDrumGainDb(MOOD_CENTER)).toBe(0);
    expect(moodLabel(MOOD_CENTER)).toBe("As written");
  });

  it("maps the corners inside the safe ranges", () => {
    for (const x of [-1, 1, 5]) {
      for (const y of [-1, 1, -5]) {
        const master = moodMaster({ x, y });
        for (const key of Object.keys(master) as (keyof typeof master)[]) {
          const range = REMIX_FX_MASTER_RANGES[key];
          expect(master[key]).toBeGreaterThanOrEqual(range.min);
          expect(master[key]).toBeLessThanOrEqual(range.max);
        }
      }
    }
    expect(moodMaster({ x: 1, y: 1 })).toEqual({ speed: 1.15, tone: 0.6, warmth: 0, space: 0 });
    expect(moodMaster({ x: -1, y: -1 })).toEqual({
      speed: 0.85,
      tone: -0.6,
      warmth: 0.4,
      space: 0.5,
    });
  });

  it("turns drums down when chill and up when hype", () => {
    expect(moodDrumGainDb({ x: -1, y: 0 })).toBe(-6);
    expect(moodDrumGainDb({ x: 1, y: 0 })).toBe(4);
    expect(moodDrumGainDb({ x: 0.33, y: 0 })).toBe(1.5);
  });

  it("finds the pad position back from the controls", () => {
    const point = { x: 0.6, y: -0.4 };
    expect(moodFromMaster(moodMaster(point))).toEqual(point);
    expect(moodFromMaster(null)).toEqual({ x: 0, y: 0 });
    expect(moodFromMaster({ speed: 1.25, tone: 1 })).toEqual({ x: 1, y: 1 });
  });

  it("names the mood in plain words", () => {
    expect(moodLabel({ x: -0.8, y: -0.5 })).toBe("Chill and dark");
    expect(moodLabel({ x: 0.9, y: 0 })).toBe("Hype");
    expect(moodLabel({ x: 0, y: 0.7 })).toBe("Bright");
  });
});

describe("Surprise me (#2946)", () => {
  it("is deterministic for a seed and never repeats the last vibe", () => {
    const first = rollSurprise({ random: seededRandom(7), shapes: [], beatAvailable: false });
    const again = rollSurprise({ random: seededRandom(7), shapes: [], beatAvailable: false });
    expect(again).toEqual(first);
    for (let seed = 0; seed < 50; seed += 1) {
      const next = rollSurprise({
        random: seededRandom(seed),
        shapes: [],
        beatAvailable: false,
        previous: first,
      });
      expect(next.vibeId).not.toBe(first.vibeId);
      expect(next.vibeId).not.toBe("none");
    }
  });

  it("only uses shapes and beats the project offers", () => {
    for (let seed = 0; seed < 100; seed += 1) {
      const roll = rollSurprise({
        random: seededRandom(seed),
        shapes: ["original"],
        beatAvailable: false,
      });
      expect(roll.shapeId).toBeNull();
      expect(roll.beat).toBeNull();
    }
    const rolls = Array.from({ length: 100 }, (_, seed) =>
      rollSurprise({ random: seededRandom(seed), shapes: ["short"], beatAvailable: true }),
    );
    expect(rolls.some((roll) => roll.shapeId === "short")).toBe(true);
    expect(rolls.some((roll) => roll.beat !== null)).toBe(true);
    expect(rolls.every((roll) => roll.shapeId === null || roll.shapeId === "short")).toBe(true);
  });

  it("describes a roll and keeps a capped history, newest first", () => {
    const roll: SurpriseRoll = {
      vibeId: "lofi",
      shapeId: "short",
      beat: { presetId: "boom_bap", kit: "lofi" },
    };
    expect(surpriseLabel(roll)).toBe("Lo-fi · Short edit · Boom bap beat");
    expect(surpriseLabel({ vibeId: "club", shapeId: null, beat: null })).toBe("Club");
    let history: SurpriseRoll[] = [];
    for (let index = 0; index < SURPRISE_HISTORY_LIMIT + 3; index += 1) {
      history = surpriseHistoryAfter(history, { ...roll, vibeId: index % 2 ? "club" : "lofi" });
    }
    expect(history).toHaveLength(SURPRISE_HISTORY_LIMIT);
  });
});

describe("mixPeaks", () => {
  it("returns null until a stem has decoded", () => {
    expect(mixPeaks([])).toBeNull();
    expect(mixPeaks([null, []])).toBeNull();
  });

  it("sums stems and scales the loudest bucket to 1", () => {
    expect(mixPeaks([[0.3, 0.4], [0.4, 0.3]])).toEqual([1, 1]);
    const mixed = mixPeaks([[0, 0.5], [0, 0]]);
    expect(mixed).toEqual([0, 1]);
  });

  it("stretches shorter lists onto the longest", () => {
    expect(mixPeaks([[1], [0, 0, 0, 0]])).toEqual([1, 1, 1, 1]);
  });
});

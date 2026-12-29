import { describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "./api";
import {
  OFFICIAL_STEMS_FORM_HINT,
  chosenPartTypes,
  describeOfficialStemUpload,
  formatFileSize,
  guessPartType,
  officialPartProblem,
  officialStemRejectionIssues,
  placePartsByName,
  sendPartsWithRelease,
  waitUntilReleaseTakesParts,
  stemTypeLabel,
} from "./officialStems";
import { testTranslator } from "../i18n/testTranslator";

const t = testTranslator("OfficialStems");
const same = (type: string) => type;
const stem = (type: string) => ({ id: `s_${type}`, type, source: "official" as const, mimeType: "audio/wav", durationSeconds: 200 });

describe("official stem upload messages (#2379)", () => {
  it("lists every part reason of a refused package", () => {
    const error = new ApiRequestError("API 400: first (and 1 more problem)", 400, {
      code: "official_stems_rejected",
      message: "first",
      issues: [
        { code: "misaligned", stemType: "vocals", message: "The vocals (v.wav) file does not line up." },
        { code: "duration_mismatch", stemType: "bass", message: "The bass (b.wav) file is 150.0 s long." },
      ],
    });
    expect(officialStemRejectionIssues(error)).toEqual([
      { stemType: "vocals", message: "The vocals (v.wav) file does not line up." },
      { stemType: "bass", message: "The bass (b.wav) file is 150.0 s long." },
    ]);
  });

  it("gives nothing for any other failure", () => {
    expect(officialStemRejectionIssues(new Error("boom"))).toEqual([]);
    expect(officialStemRejectionIssues(new ApiRequestError("x", 403, { code: "official_stems_forbidden" }))).toEqual([]);
    expect(officialStemRejectionIssues(new ApiRequestError("x", 400, { code: "official_stems_rejected", issues: "nope" }))).toEqual([]);
    expect(officialStemRejectionIssues(new ApiRequestError("x", 400, undefined))).toEqual([]);
    expect(
      officialStemRejectionIssues(new ApiRequestError("x", 400, { code: "official_stems_rejected", issues: [null, { message: "" }, { message: "ok" }] })),
    ).toEqual([{ message: "ok" }]);
  });

  it("says what was added, what was replaced and what stays on sale", () => {
    expect(describeOfficialStemUpload({ stems: [stem("bass")], replaced: 0, kept: [] }, t, same)).toBe(
      "Added bass. Buyers see it as Official, in lossless quality.",
    );
    expect(describeOfficialStemUpload({ stems: [stem("vocals"), stem("drums")], replaced: 1, kept: ["bass"] }, t, same)).toBe(
      "Added vocals, drums. Buyers see them as Official, in lossless quality. It replaces the earlier official part of the same type. Your official bass stays on sale.",
    );
    expect(describeOfficialStemUpload({ stems: [stem("vocals")], replaced: 2, kept: ["bass", "drums"] }, t, same)).toContain(
      "They replace the earlier official parts of the same type. Your official bass, drums stay on sale.",
    );
    expect(describeOfficialStemUpload({ stems: [stem("vocals")], replaced: 0 }, t, same)).not.toContain("replace");
  });

  it("tells the artist one part is enough and that other parts stay on sale", () => {
    expect(OFFICIAL_STEMS_FORM_HINT).toContain("one is enough");
    expect(OFFICIAL_STEMS_FORM_HINT).toContain("other parts stay on sale");
    expect(OFFICIAL_STEMS_FORM_HINT).not.toMatch(/full set/i);
  });

  it("formats file sizes and stem labels for the picker rows", () => {
    expect(formatFileSize(0)).toBe("0 KB");
    expect(formatFileSize(512)).toBe("1 KB");
    expect(formatFileSize(850 * 1024)).toBe("850 KB");
    expect(formatFileSize(12.34 * 1024 * 1024)).toBe("12.3 MB");
    expect(formatFileSize(240 * 1024 * 1024)).toBe("240 MB");
    expect(stemTypeLabel("vocals")).toBe("Vocals");
  });
});

describe("withdrawing an official part (#2379)", () => {
  it("says what comes off sale, what stays, and that a minted part is locked", () => {
    const message = t("withdrawBody", { type: "vocals", trackTitle: "Night Drive" });
    expect(message).toContain('official vocals part of "Night Drive" comes off sale');
    expect(message).toContain("already licensed it keep their files");
    expect(message).toContain("separated (AI) vocals stem");
    expect(message).toContain("minted cannot be withdrawn");
  });
});

const wav = (name: string) => new File(["riff"], name, { type: "audio/wav" });

describe("the artist's own parts on the Upload page", () => {
  it("reads the part a file name points to, in English and French", () => {
    expect(guessPartType("Night Drive - Vocals.wav")).toBe("vocals");
    expect(guessPartType("night_drive_VOX_v3.flac")).toBe("vocals");
    expect(guessPartType("04 batterie.wav")).toBe("drums");
    expect(guessPartType("Basse.wav")).toBe("bass");
    expect(guessPartType("gtr-lead.wav")).toBe("guitar");
    expect(guessPartType("Keys.wav")).toBe("piano");
    expect(guessPartType("autres.wav")).toBe("other");
  });

  it("never guesses from part of a word, from two parts at once, or from nothing", () => {
    // "Bassline" and "Another" are words of their own, not the bass or the other part.
    expect(guessPartType("Bassline Anthem.wav")).toBeNull();
    expect(guessPartType("Another Day.wav")).toBeNull();
    expect(guessPartType("bass and drums.wav")).toBeNull();
    expect(guessPartType("stem 3.wav")).toBeNull();
  });

  it("places files chosen together on their rows and gives back the ones it cannot place", () => {
    const earlier = wav("old bass.wav");
    const files = [wav("vocals.wav"), wav("drums.wav"), wav("lead vocal double.wav"), wav("mystery.wav"), wav("bass.wav")];
    const { parts, unplaced } = placePartsByName({ bass: earlier, piano: wav("piano.wav") }, files);
    expect(parts.vocals).toBe(files[0]);
    expect(parts.drums).toBe(files[1]);
    // A new file for a row replaces the earlier one; rows not named are kept.
    expect(parts.bass).toBe(files[4]);
    expect(parts.piano?.name).toBe("piano.wav");
    // The second vocals file of the same pick is not silently dropped on the first.
    expect(unplaced.map((file) => file.name)).toEqual(["lead vocal double.wav", "mystery.wav"]);
    expect(chosenPartTypes(parts)).toEqual(["vocals", "drums", "bass", "piano"]);
    expect(chosenPartTypes(undefined)).toEqual([]);
  });

  it("refuses a lossy, empty or oversized part before anything is sent", () => {
    expect(officialPartProblem({ name: "vocals.mp3", size: 10 })).toBe("notLossless");
    expect(officialPartProblem({ name: "vocals.wav", size: 0 })).toBe("empty");
    expect(officialPartProblem({ name: "vocals.FLAC", size: 301 * 1024 * 1024 })).toBe("tooBig");
    expect(officialPartProblem({ name: "vocals.wav", size: 300 * 1024 * 1024 })).toBeNull();
  });

  it("sends each track's parts in turn and reports what was added and what was refused", async () => {
    const refusal = new ApiRequestError("API 400: no", 400, {
      code: "official_stems_rejected",
      issues: [{ stemType: "drums", message: "The drums (d.wav) file is silent." }],
    });
    const send = vi.fn(async (trackId: string) => {
      if (trackId === "t2") throw refusal;
      if (trackId === "t3") throw new TypeError("Failed to fetch");
      return { stems: [stem("vocals"), stem("bass")] };
    });
    const seen: number[] = [];
    const outcomes = await sendPartsWithRelease({
      tracks: [
        { trackId: "t1", trackTitle: "One", parts: { vocals: wav("v.wav"), bass: wav("b.wav") } },
        { trackId: "t2", trackTitle: "Two", parts: { drums: wav("d.wav") } },
        { trackId: "t3", trackTitle: "Three", parts: { drums: wav("d.wav") } },
        { trackId: undefined, trackTitle: "Four", parts: { drums: wav("d.wav") } },
      ],
      send,
      onTrack: (index) => seen.push(index),
      retryMs: 0,
    });
    expect(seen).toEqual([0, 1, 2, 3]);
    expect(outcomes).toEqual([
      { trackTitle: "One", added: ["vocals", "bass"], waiting: false, issues: [], failed: false },
      { trackTitle: "Two", added: [], waiting: false, issues: [{ stemType: "drums", message: "The drums (d.wav) file is silent." }], failed: false },
      { trackTitle: "Three", added: [], waiting: false, issues: [], failed: true },
      { trackTitle: "Four", added: [], waiting: false, issues: [], failed: true },
    ]);
    // A track the server never named is not sent anywhere.
    const held = await sendPartsWithRelease({
      tracks: [{ trackId: "t1", trackTitle: "One", parts: { vocals: wav("v.wav") } }],
      send: async () => ({ stems: [stem("vocals")], held: true }),
    });
    // Accepted, and waiting for the song's audio check.
    expect(held[0]).toEqual({ trackTitle: "One", added: ["vocals"], waiting: true, issues: [], failed: false });
    expect(describeOfficialStemUpload({ stems: [stem("vocals"), stem("bass")], replaced: 0, kept: [], held: true }, t, same)).toBe(
      "Your parts passed their checks: vocals, bass. They show as Official once this release has passed its audio check.",
    );
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("asks again when the release is not open to parts yet or the limit was reached, then gives up", async () => {
    const notYet = new ApiRequestError("API 409: not ready", 409, { code: "official_stems_release_not_ready" });
    let calls = 0;
    const outcomes = await sendPartsWithRelease({
      tracks: [{ trackId: "t1", trackTitle: "One", parts: { vocals: wav("v.wav") } }],
      send: async () => {
        calls += 1;
        if (calls < 2) throw notYet;
        return { stems: [stem("vocals")] };
      },
      retryMs: 0,
    });
    expect(calls).toBe(2);
    expect(outcomes[0].added).toEqual(["vocals"]);

    const busy = vi.fn(async () => {
      throw new ApiRequestError("API 429: slow down", 429, undefined);
    });
    const gaveUp = await sendPartsWithRelease({
      tracks: [{ trackId: "t1", trackTitle: "One", parts: { vocals: wav("v.wav") } }],
      send: busy,
      retryMs: 0,
    });
    expect(busy).toHaveBeenCalledTimes(6);
    expect(gaveUp[0]).toEqual({ trackTitle: "One", added: [], waiting: false, issues: [], failed: true });
  });

  it("asks the release until it takes parts, and never gives up on one failed read", async () => {
    const answers: Array<() => unknown> = [
      () => { throw new Error("offline"); },
      () => null,
      () => ({ status: "processing", rightsEvaluatedAt: null, tracks: [] }),
      () => ({ status: "processing", rightsEvaluatedAt: null, tracks: [{ id: "b", position: 2 }, { id: "a", position: 1 }] }),
      () => ({ status: "processing", rightsEvaluatedAt: "2026-12-29T10:00:00Z", tracks: [{ id: "b", position: 2 }, { id: "a", position: 1 }] }),
    ];
    let asked = 0;
    const read = async () => answers[Math.min(asked++, answers.length - 1)]() as never;
    expect(await waitUntilReleaseTakesParts({ read, intervalMs: 0 })).toEqual(["a", "b"]);
    expect(asked).toBe(5);
    // Time is up: the tracks seen last get one try. A failed release gets none.
    expect(
      await waitUntilReleaseTakesParts({ read: async () => ({ status: "processing", tracks: [{ id: "a", position: 1 }] }), timeoutMs: 0 }),
    ).toEqual(["a"]);
    expect(await waitUntilReleaseTakesParts({ read: async () => ({ status: "failed", tracks: [{ id: "a", position: 1 }] }) })).toEqual([]);
    expect(await waitUntilReleaseTakesParts({ read: async () => ({ status: "ready", tracks: [{ id: "a", position: 1 }] }) })).toEqual(["a"]);
  });

  it("sends a track's files again once, not in a loop, when the release is not open yet", async () => {
    const send = vi.fn(async () => {
      throw new ApiRequestError("x", 409, { code: "official_stems_release_not_ready" });
    });
    const [outcome] = await sendPartsWithRelease({
      tracks: [{ trackId: "t1", trackTitle: "One", parts: { vocals: new File(["x"], "v.wav") } }],
      send,
      retryMs: 0,
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(outcome.failed).toBe(true);
  });
});

import { ApiRequestError, OFFICIAL_STEM_TYPES, type OfficialStemType, type OfficialStemUploadResponse } from "./api";
import type { Translator } from "../i18n/translator";

/** One reason an official stem package was refused; `stemType` is set when it is about one part. */
export type OfficialStemIssue = { stemType?: string; message: string };

/**
 * The reasons an official stem upload was refused (#1976, #2379): the server
 * answers 400 `official_stems_rejected` with one readable sentence per problem,
 * each naming its part. Empty for any other failure.
 */
export function officialStemRejectionIssues(error: unknown): OfficialStemIssue[] {
  if (!(error instanceof ApiRequestError) || error.status !== 400) return [];
  const details = error.details as { code?: unknown; issues?: unknown } | undefined;
  if (!details || details.code !== "official_stems_rejected" || !Array.isArray(details.issues)) return [];
  const issues: OfficialStemIssue[] = [];
  for (const raw of details.issues) {
    const issue = raw as { message?: unknown; stemType?: unknown } | null;
    if (!issue || typeof issue.message !== "string" || issue.message.length === 0) continue;
    issues.push(
      typeof issue.stemType === "string" && issue.stemType ? { stemType: issue.stemType, message: issue.message } : { message: issue.message },
    );
  }
  return issues;
}

/** "12.3 MB", "850 KB": a file size for the picker row. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

/** "Vocals": the stem type as a chip or row label. */
export function stemTypeLabel(type: string): string {
  return type ? type[0].toUpperCase() + type.slice(1) : type;
}

/** What the artist is told after a successful upload: what was added, what was replaced, what stays on sale. */
export function describeOfficialStemUpload(
  result: Pick<OfficialStemUploadResponse, "stems" | "replaced" | "kept" | "held">,
  t: Translator<"OfficialStems">,
  stemType: (type: string) => string,
): string {
  const list = (types: string[]) => types.map((type) => stemType(type)).join(", ");
  const added = [...new Set(result.stems.map((stem) => stem.type))];
  // Checked and kept, but not on the release yet: nothing was replaced on it either.
  if (result.held) return t("done.held", { list: list(added), count: added.length });
  const parts: string[] = [t("done.added", { list: list(added), count: added.length })];
  if (result.replaced > 0) parts.push(t("done.replaced", { count: result.replaced }));
  if (result.kept && result.kept.length > 0) {
    parts.push(t("done.kept", { list: list(result.kept), count: result.kept.length }));
  }
  return parts.join(" ");
}

/** The hint under the upload form: a partial package is fine, and a part replaces only its own type. */
export const OFFICIAL_STEMS_FORM_HINT =
  "Upload as many parts as you have: one is enough. Each part is checked on its own against the published mix, " +
  "and when you upload every part the track is sold with, together they must also sound like the mix. " +
  "A part replaces your earlier official part of the same type; the other parts stay on sale.";

/** Accepted formats and size, shown on every picker row. */
export const OFFICIAL_STEMS_ACCEPTED_FORMATS = "WAV or FLAC, up to 300 MB each";

/** The artist's own parts of one track, by part type. */
export type OfficialParts = Partial<Record<OfficialStemType, File>>;

export const OFFICIAL_STEM_MAX_FILE_MB = 300;

/** Why a chosen part cannot be used, or null: lossless, not empty, within the size the server takes. */
export function officialPartProblem(file: Pick<File, "name" | "size">): "notLossless" | "empty" | "tooBig" | null {
  if (!/\.(wav|flac)$/i.test(file.name)) return "notLossless";
  if (file.size <= 0) return "empty";
  return file.size > OFFICIAL_STEM_MAX_FILE_MB * 1024 * 1024 ? "tooBig" : null;
}

/** Words in a file name that name a part, in the languages the app speaks. */
const PART_WORDS: Record<OfficialStemType, readonly string[]> = {
  vocals: ["vocals", "vocal", "vox", "voice", "voices", "voix", "chant", "acapella"],
  drums: ["drums", "drum", "batterie", "percussion", "percussions", "perc"],
  bass: ["bass", "basse"],
  guitar: ["guitar", "guitars", "guitare", "guitares", "gtr"],
  piano: ["piano", "keys", "keyboard", "clavier"],
  other: ["other", "others", "autre", "autres", "rest"],
};

/**
 * The part a file name points to, or null when it names none or several
 * ("bass and drums.wav"). Only a suggestion the artist sees and can change:
 * the server never guesses a part from a name.
 */
export function guessPartType(fileName: string): OfficialStemType | null {
  const words = new Set(
    fileName
      .replace(/\.[a-z0-9]+$/i, "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean),
  );
  const found = OFFICIAL_STEM_TYPES.filter((type) => PART_WORDS[type].some((word) => words.has(word)));
  return found.length === 1 ? found[0] : null;
}

/**
 * Places several files chosen at once on the part rows by their names. A file
 * that names no part, or a part already taken by another file of the same
 * pick, is given back in `unplaced` for the artist to place by hand.
 */
export function placePartsByName(current: OfficialParts, files: File[]): { parts: OfficialParts; unplaced: File[] } {
  const parts: OfficialParts = { ...current };
  const taken = new Set<OfficialStemType>();
  const unplaced: File[] = [];
  for (const file of files) {
    const type = guessPartType(file.name);
    if (!type || taken.has(type)) {
      unplaced.push(file);
      continue;
    }
    taken.add(type);
    parts[type] = file;
  }
  return { parts, unplaced };
}

/** The part types chosen, in the usual order. */
export function chosenPartTypes(parts: OfficialParts | undefined): OfficialStemType[] {
  return OFFICIAL_STEM_TYPES.filter((type) => Boolean(parts?.[type]));
}

/** What became of the parts sent with one track of a new release. */
export type TrackPartsOutcome = {
  trackTitle: string;
  /** The part types that passed their checks. Empty when the package was refused. */
  added: string[];
  /** They wait for the song's audio check before they show on the release. */
  waiting: boolean;
  /** One reason per refused part, from the server's checks. */
  issues: OfficialStemIssue[];
  /** Not sent, or not answered: nothing is known to be wrong with the files. */
  failed: boolean;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the upload page reads of a release that was just received. */
export type ReceivedRelease = {
  status?: string | null;
  rightsEvaluatedAt?: string | null;
  tracks?: Array<{ id: string; position: number }> | null;
};

/**
 * Asks, lightly, until a release that was just received takes parts: its
 * tracks exist and its rights route is decided. Gives the track ids in album
 * order. A read that fails (a lost connection, a release not stored yet) is
 * simply asked again, so one bad moment never costs the artist their parts.
 * When the time runs out the tracks seen last are given, for one honest try;
 * a release that failed or was withdrawn gives none.
 */
export async function waitUntilReleaseTakesParts(input: {
  read: () => Promise<ReceivedRelease | null | undefined>;
  timeoutMs?: number;
  intervalMs?: number;
}): Promise<string[]> {
  const deadline = Date.now() + (input.timeoutMs ?? 60_000);
  const intervalMs = input.intervalMs ?? 1_000;
  let seen: string[] = [];
  for (;;) {
    const release = await input.read().catch(() => null);
    if (release) {
      const status = (release.status ?? "").toLowerCase();
      seen = [...(release.tracks ?? [])].sort((a, b) => a.position - b.position).map((track) => track.id);
      if (seen.length > 0 && (status === "ready" || status === "published" || (status === "processing" && release.rightsEvaluatedAt))) return seen;
      if (status && !["processing", "ready", "published", "pending"].includes(status)) return [];
    }
    if (Date.now() >= deadline) return seen;
    await pause(intervalMs);
  }
}

/**
 * Sends the parts of the tracks of a release that has just been received, one
 * track at a time. Never throws: a refusal or a lost connection is that
 * track's outcome, and the release is published either way.
 */
export async function sendPartsWithRelease(input: {
  tracks: Array<{ trackId: string | undefined; trackTitle: string; parts: OfficialParts }>;
  send: (trackId: string, parts: OfficialParts) => Promise<Pick<OfficialStemUploadResponse, "stems" | "held">>;
  onTrack?: (index: number) => void;
  /** How long to wait before asking again; tests pass 0. */
  retryMs?: number;
}): Promise<TrackPartsOutcome[]> {
  const retryMs = input.retryMs ?? 3_000;
  const outcomes: TrackPartsOutcome[] = [];
  for (const [index, track] of input.tracks.entries()) {
    input.onTrack?.(index);
    const outcome: TrackPartsOutcome = { trackTitle: track.trackTitle, added: [], waiting: false, issues: [], failed: false };
    outcomes.push(outcome);
    if (!track.trackId) {
      outcome.failed = true;
      continue;
    }
    for (let attempt = 0; ; attempt += 1) {
      try {
        const result = await input.send(track.trackId, track.parts);
        outcome.added = [...new Set(result.stems.map((stem) => stem.type))];
        outcome.waiting = result.held === true;
      } catch (error) {
        // 409: the release was received a moment ago and is not open to parts
        // yet. 429: several tracks in a row went over the per-minute limit.
        const status = error instanceof ApiRequestError ? error.status : 0;
        const code = error instanceof ApiRequestError ? (error.details as { code?: unknown } | undefined)?.code : undefined;
        const notOpenYet = status === 409 && code === "official_stems_release_not_ready";
        // The release is asked first (`waitUntilReleaseTakesParts`), so "not
        // open yet" is rare here: the files are sent again once, not in a loop.
        if ((notOpenYet && attempt < 1) || (status === 429 && attempt < 5)) {
          await pause(status === 429 ? retryMs * 5 : retryMs);
          continue;
        }
        outcome.issues = officialStemRejectionIssues(error);
        outcome.failed = outcome.issues.length === 0;
      }
      break;
    }
  }
  return outcomes;
}

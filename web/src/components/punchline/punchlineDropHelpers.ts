/**
 * Pure helpers for the Punchline Drop builder (#484).
 *
 * These are deliberately framework-free and exported for direct unit testing
 * (the repo convention for this kind of component). Every limit here mirrors the
 * backend service validation in `punchline-drop.service.ts` so a moment the
 * builder accepts is always publishable.
 */

import type { PunchlineDrop, PunchlineMomentInput } from "../../lib/api";
import { activeLocale } from "../../i18n/format";

// Mirror of the backend limits (punchline-drop.service.ts).
export const MOMENT_TITLE_MAX = 120;
export const MOMENT_LYRIC_MAX = 500;
export const ARTWORK_URL_MAX = 2048;
export const EDITION_MIN = 1;
export const EDITION_MAX = 10_000;
// Canonical artist-set moment price band (#1462): free, or $3.00–$9.99 (floor raised by #3144) per
// edition. Mirrors the backend validation in punchline-drop.service.ts.
export const MIN_PRICED_CENTS = 300;
export const MAX_PRICED_CENTS = 999;

const ARTWORK_URL_PATTERN = /^(https?:\/\/|ipfs:\/\/)/i;

/**
 * Umbrella naming (operator decision 2026-07-11): the product is "Drops";
 * "Punchline" is the first drop KIND, shown as a per-drop chip. Other kinds
 * (Crescendo, Hook, Solo…) arrive with #1476, which wires this to data.
 */
export const DROP_KIND_LABEL = "Punchline";

/**
 * #3131: the rights class reaches the client as a code name
 * (`NON_COMMERCIAL_COLLECTIBLE`). Show a plain label instead; an unknown
 * class falls back to a readable form of its code, never the raw code.
 */
export function rightsLabelText(
  rightsLabel: string,
  t: (key: "rights.nonCommercial") => string,
): string {
  if (rightsLabel === "NON_COMMERCIAL_COLLECTIBLE") return t("rights.nonCommercial");
  const words = rightsLabel.replace(/_/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

/**
 * Clip length label ("9.9s"). Lives in this PURE module (not the "use client"
 * clip selector) because the collectible card renders inside React Server
 * Components (public profile showcase, /moments permalink) — importing a
 * client-module export there makes it a client reference and CALLING it
 * during server render crashes the page (#1477 staging regression).
 */
export function formatClipDuration(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  return `${seconds.toFixed(1)}s`;
}

// ---------------------------------------------------------------------------
// Display masking for socially-weighted words (operator decision 2026-07-11)
// ---------------------------------------------------------------------------

/**
 * Words masked on every public lyric render. Display-only: the stored lyric is
 * never mutated — artists wrote it, the platform just doesn't broadcast it on
 * discovery surfaces. Word-boundary matched, case-insensitive; each pattern
 * covers its common spelling variants. Extend deliberately, not casually.
 */
const MASKED_LYRIC_WORDS = [/\bnigg(?:a|er)s?\b/gi];

/**
 * Mask socially-weighted words for display: first and last letters kept, the
 * middle starred (e.g. "n***a", "n****s"). Pure and idempotent.
 */
export function maskSensitiveLyric(text: string): string {
  let masked = text;
  for (const pattern of MASKED_LYRIC_WORDS) {
    masked = masked.replace(pattern, (match) => {
      return `${match[0]}${"*".repeat(Math.max(1, match.length - 2))}${match[match.length - 1]}`;
    });
  }
  return masked;
}

// ---------------------------------------------------------------------------
// Price: dollars <-> integer cents
// ---------------------------------------------------------------------------

export type PriceParseResult =
  | { ok: true; cents: number }
  | { ok: false; error: string };

/**
 * Parse an artist-entered dollar amount ("1.50", "0", "12") into integer cents.
 * Blank, non-numeric, negative, over-precise, or too-large inputs are rejected
 * with a human message. `0` is allowed and means "free to claim".
 */
export function parsePriceDollarsToCents(input: string): PriceParseResult {
  const trimmed = input.trim();
  if (trimmed === "") {
    return { ok: false, error: "Enter a price — use 0 to make it free." };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return {
      ok: false,
      error: "Enter a dollar amount like 3.00 (or 0 for free).",
    };
  }
  const cents = Math.round(Number.parseFloat(trimmed) * 100);
  if (!Number.isFinite(cents) || cents < 0) {
    return { ok: false, error: "Price can’t be negative." };
  }
  // Free is always allowed; a priced moment must sit inside the canonical band.
  if (cents !== 0 && (cents < MIN_PRICED_CENTS || cents > MAX_PRICED_CENTS)) {
    return {
      ok: false,
      error: `Price must be $0 (free) or between $${(MIN_PRICED_CENTS / 100).toFixed(2)} and $${(MAX_PRICED_CENTS / 100).toFixed(2)}.`,
    };
  }
  return { ok: true, cents };
}

/** Card/summary label for a price in cents. 0 → "Free to claim". */
export function formatPriceCents(cents: number): string {
  if (!Number.isFinite(cents) || cents <= 0) {
    return "Free to claim";
  }
  return `$${(cents / 100).toFixed(2)}`;
}

/** The dollars string for an edit form, from stored cents. */
export function centsToPriceDollars(cents: number): string {
  if (!Number.isFinite(cents) || cents <= 0) {
    return "0";
  }
  return (cents / 100).toFixed(2);
}

/** "Limited edition of 100" — the only edition model in the MVP. */
export function formatEditionLabel(size: number): string {
  return `Limited edition of ${size.toLocaleString(activeLocale())}`;
}

// ---------------------------------------------------------------------------
// Moment input validation
// ---------------------------------------------------------------------------

/**
 * Who may claim a free moment (#3144). Mirrors the server list; `open` is the
 * default and the only rule a priced moment can carry.
 */
export const CLAIM_RULES = [
  "open",
  "track_listeners",
  "release_listeners",
  "show_supporters",
] as const;
export type ClaimRule = (typeof CLAIM_RULES)[number];

/** A stored rule read for display. Unknown or missing values show as open. */
export function readClaimRule(value: string | null | undefined): ClaimRule {
  return (CLAIM_RULES as readonly string[]).includes(value ?? "")
    ? (value as ClaimRule)
    : "open";
}

export interface MomentInputFields {
  /** Omitted = open to everyone. */
  claimRule?: string;
  title: string;
  lyricText: string;
  artworkUrl: string;
  editionSize: string;
  priceDollars: string;
  startMs: number | null;
  endMs: number | null;
}

export interface MomentInputBounds {
  minMs: number;
  maxMs: number;
  /** The moment's source layer; drives lyric vs caption copy (#2522). */
  sourceLayer?: string | null;
}

export interface MomentTextCopy {
  label: string;
  placeholder: string;
  missing: string;
  tooLong: string;
}

/**
 * The moment's text field reads as a lyric for a vocal moment and as a short
 * caption for any other stem or the full mix (#2522). The stored field stays
 * `lyricText`.
 */
export function momentTextCopy(sourceLayer?: string | null): MomentTextCopy {
  const layer = sourceLayer?.trim().toLowerCase() || "vocals";
  if (layer === "vocals") {
    return {
      label: "Lyric",
      placeholder: "The exact words in this moment",
      missing: "Add the lyric for this moment.",
      tooLong: `Lyric must be ${MOMENT_LYRIC_MAX} characters or fewer — a punchline, not the whole song.`,
    };
  }
  return {
    label: "Caption",
    placeholder: "A short line fans will see, e.g. “The strings take over”",
    missing: "Add a short caption for this moment.",
    tooLong: `Caption must be ${MOMENT_LYRIC_MAX} characters or fewer.`,
  };
}

export type MomentFieldKey =
  | "title"
  | "lyricText"
  | "artworkUrl"
  | "editionSize"
  | "price"
  | "range";

export type MomentValidationResult =
  | { ok: true; value: PunchlineMomentInput }
  | { ok: false; errors: Partial<Record<MomentFieldKey, string>> };

function boundSeconds(ms: number): string {
  const s = ms / 1000;
  return Number.isInteger(s) ? `${s}s` : `${s.toFixed(1)}s`;
}

/**
 * Validate the whole moment form against the same limits the backend enforces.
 * Returns either a ready-to-send `PunchlineMomentInput` or a per-field error map
 * so the editor can render inline messages next to the offending control.
 */
export function validateMomentInput(
  fields: MomentInputFields,
  bounds: MomentInputBounds,
): MomentValidationResult {
  const errors: Partial<Record<MomentFieldKey, string>> = {};

  const title = fields.title.trim();
  if (!title) {
    errors.title = "Give this moment a title.";
  } else if (title.length > MOMENT_TITLE_MAX) {
    errors.title = `Title must be ${MOMENT_TITLE_MAX} characters or fewer.`;
  }

  const lyricText = fields.lyricText.trim();
  const textCopy = momentTextCopy(bounds.sourceLayer);
  if (!lyricText) {
    errors.lyricText = textCopy.missing;
  } else if (lyricText.length > MOMENT_LYRIC_MAX) {
    errors.lyricText = textCopy.tooLong;
  }

  let artworkUrl: string | null = null;
  const art = fields.artworkUrl.trim();
  if (art.length > 0) {
    if (!ARTWORK_URL_PATTERN.test(art)) {
      errors.artworkUrl = "Artwork must be an http(s) or ipfs link.";
    } else if (art.length > ARTWORK_URL_MAX) {
      errors.artworkUrl = "Artwork link is too long.";
    } else {
      artworkUrl = art;
    }
  }

  let editionSize = Number.NaN;
  const editionRaw = fields.editionSize.trim();
  if (!/^\d+$/.test(editionRaw)) {
    errors.editionSize = "Enter a whole number of editions.";
  } else {
    editionSize = Number.parseInt(editionRaw, 10);
    if (editionSize < EDITION_MIN || editionSize > EDITION_MAX) {
      errors.editionSize = `Editions must be between ${EDITION_MIN} and ${EDITION_MAX.toLocaleString(activeLocale())}.`;
    }
  }

  let priceCents = 0;
  const price = parsePriceDollarsToCents(fields.priceDollars);
  const claimRule = readClaimRule(fields.claimRule);
  if (!price.ok) {
    errors.price = price.error;
  } else if (claimRule !== "open" && price.cents !== 0) {
    // An earned moment is never sold.
    errors.price = "A moment reserved for fans who earned it must be free.";
  } else {
    priceCents = price.cents;
  }

  const { startMs, endMs } = fields;
  if (startMs == null || endMs == null) {
    errors.range = "Select a clip range on the vocals.";
  } else if (endMs <= startMs) {
    errors.range = "Clip end must come after the start.";
  } else {
    const length = endMs - startMs;
    if (length < bounds.minMs) {
      errors.range = `Clip is too short — clips must be at least ${boundSeconds(bounds.minMs)}.`;
    } else if (length > bounds.maxMs) {
      errors.range = `Clip is too long — clips must be at most ${boundSeconds(bounds.maxMs)}.`;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      title,
      lyricText,
      artworkUrl,
      startMs: startMs as number,
      endMs: endMs as number,
      editionSize,
      priceCents,
      claimRule,
    },
  };
}

// ---------------------------------------------------------------------------
// Builder view selection (state machine)
// ---------------------------------------------------------------------------

export type PunchlineView =
  | "select-track"
  | "loading"
  | "error"
  | "ineligible"
  | "overview"
  | "builder";

/**
 * Decide which view the panel shows for the current track. An active draft
 * always wins (the artist is mid-build); otherwise eligibility drives the gate.
 */
export function selectPunchlineView(input: {
  selectedTrackId: string | null;
  activeDraft: PunchlineDrop | null;
  loading: boolean;
  error: boolean;
  eligible: boolean | null;
}): PunchlineView {
  if (input.activeDraft) {
    return "builder";
  }
  if (!input.selectedTrackId) {
    return "select-track";
  }
  if (input.loading || input.eligible == null) {
    return "loading";
  }
  if (input.error) {
    return "error";
  }
  if (!input.eligible) {
    return "ineligible";
  }
  return "overview";
}

/** The newest draft among a track's drops (resume target), or null. */
export function newestDraft(drops: PunchlineDrop[]): PunchlineDrop | null {
  return drops.find((d) => d.status === "draft") ?? null;
}

/** Published drops only, for the overview summaries. */
export function publishedDrops(drops: PunchlineDrop[]): PunchlineDrop[] {
  return drops.filter((d) => d.status === "published");
}

/** Total editions across a drop's moments (shown in the publish review). */
export function totalEditions(drop: Pick<PunchlineDrop, "moments">): number {
  return drop.moments.reduce((sum, m) => sum + m.editionSize, 0);
}

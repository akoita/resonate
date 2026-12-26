/**
 * Pure helpers for the fan-facing Collect Moments module (#486).
 *
 * Framework-free and exported for direct unit testing (repo convention). The
 * collect-state selector is the single source of truth for what the Collect
 * CTA shows, so every state (owned / sold out / paid-pending / sign-in /
 * collectable) is decided in one tested place.
 */

import { API_BASE, type PunchlineDrop, type PunchlineMoment } from "../../lib/api";
import { activeLocale } from "../../i18n/format";

/**
 * Resolve a stored clip asset uri into something the browser can play.
 * GCS/IPFS assets are absolute URLs already; local-storage assets are
 * API-relative paths shaped `/catalog/stems/<file>/blob`.
 */
export function resolveClipUrl(clipAssetUri: string | null): string | null {
  if (!clipAssetUri) {
    return null;
  }
  const trimmed = clipAssetUri.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `${API_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

export type MomentCollectState =
  | "collectable" // free, editions remain, signed in, not owned yet
  | "collectable_paid" // priced, editions remain, signed in — buy on the x402 rail (#1462)
  | "sign_in" // editions remain, not signed in
  | "owned" // the viewer already owns an edition
  | "sold_out"; // no editions remain

/**
 * Decide the CTA state for one moment. Owned wins over sold-out (owning an
 * edition of a sold-out moment should read as success, not scarcity), and
 * sold-out wins over payment (an unbuyable moment is out regardless of price).
 * Priced moments now collect on the live x402 rail (#1462); signed-out fans get
 * the sign-in CTA whether the moment is free or priced.
 */
export function momentCollectState(input: {
  moment: Pick<PunchlineMoment, "editionSize" | "priceCents" | "collectedCount">;
  ownedMomentIds: ReadonlySet<string>;
  momentId: string;
  signedIn: boolean;
}): MomentCollectState {
  if (input.ownedMomentIds.has(input.momentId)) {
    return "owned";
  }
  if (input.moment.collectedCount >= input.moment.editionSize) {
    return "sold_out";
  }
  if (!input.signedIn) {
    return "sign_in";
  }
  return input.moment.priceCents > 0 ? "collectable_paid" : "collectable";
}

/** "97 of 100 left" / "Sold out" — the scarcity line under each card. */
export function formatEditionsRemaining(
  editionSize: number,
  collectedCount: number,
): string {
  const remaining = Math.max(0, editionSize - collectedCount);
  if (remaining === 0) {
    return "Sold out";
  }
  return `${remaining.toLocaleString(activeLocale())} of ${editionSize.toLocaleString(activeLocale())} left`;
}

/** Drops that actually have moments, for rendering. */
export function collectableDrops(drops: PunchlineDrop[]): PunchlineDrop[] {
  return drops.filter(
    (drop) => drop.status === "published" && drop.moments.length > 0,
  );
}

/**
 * Set progress for one drop: how many of its moments the viewer owns.
 * Returns null when signed out (no progress to show).
 */
export function dropSetProgress(
  drop: Pick<PunchlineDrop, "moments">,
  ownedMomentIds: ReadonlySet<string>,
  signedIn: boolean,
): { owned: number; total: number; complete: boolean } | null {
  if (!signedIn) {
    return null;
  }
  const total = drop.moments.length;
  const owned = drop.moments.filter((m) => ownedMomentIds.has(m.id)).length;
  return { owned, total, complete: total > 0 && owned >= total };
}

/**
 * Map a collect API error onto a readable message + a state nudge. Prefers a
 * structured backend `code` (set on PunchlineCheckoutError for the paid rail),
 * falling back to substring matching for free-path errors.
 */
export function describeCollectError(error: unknown): {
  message: string;
  becameState: MomentCollectState | null;
} {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const text = error instanceof Error ? error.message : String(error);
  const has = (token: string) => code === token || text.includes(token);

  if (has("paid_but_unfulfilled")) {
    return {
      // The payment cleared but no edition could be granted — be honest.
      message:
        "Your payment went through, but this edition could no longer be collected. Support will refund you — no edition was granted.",
      becameState: null,
    };
  }
  if (has("payment_verification_failed")) {
    return {
      message: "We couldn't verify the payment. If you were charged, contact support — no edition was granted.",
      becameState: null,
    };
  }
  if (has("sold_out")) {
    return {
      message: "Just sold out — all editions are gone.",
      becameState: "sold_out",
    };
  }
  if (has("not_earned")) {
    return {
      message: "This moment is reserved for fans who earned it. See how under the moment.",
      becameState: null,
    };
  }
  if (has("already_collected")) {
    return {
      message: "You already own an edition of this moment.",
      becameState: "owned",
    };
  }
  return {
    message: "Could not collect this moment. Please try again.",
    becameState: null,
  };
}

/** Release-level summary the hero/strip discovery affordances render (#490 UX). */
export type PunchlineCollectSummary = {
  dropCount: number;
  momentCount: number;
};

/** Aggregate the fetched per-track drops into the release-level summary. */
export function summarizeCollectableDrops(
  dropsByTrack: ReadonlyMap<string, PunchlineDrop[]>,
): PunchlineCollectSummary {
  let dropCount = 0;
  let momentCount = 0;
  for (const drops of dropsByTrack.values()) {
    for (const drop of drops) {
      dropCount += 1;
      momentCount += drop.moments.length;
    }
  }
  return { dropCount, momentCount };
}

/** "3 moments" / "1 moment" — the DROPS overview-strip cell value. */
export function formatCollectSummaryValue(
  summary: PunchlineCollectSummary,
): string {
  return `${summary.momentCount} ${summary.momentCount === 1 ? "moment" : "moments"}`;
}

/**
 * Smooth-scroll to a page section and pulse a highlight ring on it so the eye
 * lands where the click meant to go. The class is removed after the animation
 * so repeat clicks pulse again.
 */
export function scrollToPunchlineSection(sectionId: string): void {
  const el = document.getElementById(sectionId);
  if (!el) {
    return;
  }
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.classList.remove("punchline-anchor-highlight");
  // Force a reflow so re-adding the class restarts the CSS animation.
  void (el as HTMLElement).offsetWidth;
  el.classList.add("punchline-anchor-highlight");
  window.setTimeout(
    () => el.classList.remove("punchline-anchor-highlight"),
    2100,
  );
}

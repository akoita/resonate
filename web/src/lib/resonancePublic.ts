/**
 * Server-side reads for public Resonance links (`/resonance/s/<token>`).
 * The backend returns a reduced year (no day-level activity, no artwork,
 * nothing that names the listener); see `toPublicRecap` in the backend.
 */
import type { YearRecap } from "./api";
import { serverBackendBase } from "./momentShare";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export function isShareToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export function resonanceSharePath(token: string, story?: string | null): string {
  return `/resonance/s/${encodeURIComponent(token)}${story ? `/${encodeURIComponent(story)}` : ""}`;
}

/** The shared year, or null when the link is unknown, revoked or unreachable. */
export async function fetchSharedResonance(token: string): Promise<YearRecap | null> {
  if (!isShareToken(token)) return null;
  try {
    const res = await fetch(`${serverBackendBase()}/listening/recap/shared/${encodeURIComponent(token)}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as YearRecap;
  } catch {
    return null;
  }
}

/** Seeds a shared year's signature: stable per link, and never the listener's id. */
export function sharedSeed(token: string, year: number): string {
  return `share:${token}:${year}`;
}

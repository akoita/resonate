/**
 * Clip delivery paths. A stored clip address is an object in private storage,
 * so it never reaches a client: every response that carries a clip names the
 * backend route that serves its bytes instead, and the route decides who may
 * hear it.
 */

/** Route for a moment's clip, or null while the moment has no clip yet. */
export function momentClipPath(
  momentId: string,
  clipAssetUri: string | null | undefined,
): string | null {
  if (!clipAssetUri) return null;
  return `/punchline/moments/${encodeURIComponent(momentId)}/clip`;
}

/** Route for a set reward's bonus clip, or null while it has none. */
export function unlockClipPath(
  unlockId: string,
  clipAssetUri: string | null | undefined,
): string | null {
  if (!clipAssetUri) return null;
  return `/punchline/unlocks/${encodeURIComponent(unlockId)}/clip`;
}

/** Clip responses may be kept by the listener's browser, never by a shared cache. */
export const CLIP_CACHE_CONTROL = "private, max-age=3600";

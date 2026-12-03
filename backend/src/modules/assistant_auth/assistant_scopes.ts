/**
 * What an outside assistant may be allowed to do for a listener (#2807,
 * ADR-TE-9).
 *
 * Free actions only. No scope can buy, pay, sign, hold keys or move funds, and
 * `assistant_scopes.spec.ts` pins this list so adding one is a reviewed change.
 * The labels are what the consent screen and Settings show, in plain words.
 */
export const ASSISTANT_SCOPES = [
  "catalog:read",
  "library:read",
  "library:write",
  "playback",
  "taste:read",
  "listening:read",
] as const;

export type AssistantScope = (typeof ASSISTANT_SCOPES)[number];

export const ASSISTANT_SCOPE_DETAILS: Record<
  AssistantScope,
  { label: string; description: string }
> = {
  "catalog:read": {
    label: "Browse the catalog",
    description: "Search releases and read track details, as anyone can on Resonate.",
  },
  "library:read": {
    label: "See your library",
    description: "Read your saved tracks, followed artists and playlists.",
  },
  "library:write": {
    label: "Edit your library",
    description: "Save tracks, follow artists, and create or add to playlists.",
  },
  playback: {
    label: "Play on your devices",
    description:
      "Start, pause or queue music on a Resonate app you have open. It cannot play anywhere else.",
  },
  "taste:read": {
    label: "Read your taste summary",
    description: "Read the short summary of what you like that you can see and edit in Resonate.",
  },
  "listening:read": {
    label: "See your listening stats",
    description:
      "Read your listening stats and your Resonance year in review (top artists, tracks, genres and minutes), as you see them in Resonate.",
  },
};

/** The standard scope that lets an assistant stay connected without signing in again. */
export const ASSISTANT_REFRESH_SCOPE = "offline_access";

export function isAssistantScope(value: string): value is AssistantScope {
  return (ASSISTANT_SCOPES as readonly string[]).includes(value);
}

/**
 * The listener scopes in a space-separated OAuth scope string, deduplicated, in
 * the canonical order. Unknown scopes are dropped, never granted.
 */
export function parseAssistantScopes(raw: string | undefined | null): AssistantScope[] {
  const requested = new Set((raw ?? "").split(/\s+/).filter(Boolean));
  return ASSISTANT_SCOPES.filter((scope) => requested.has(scope));
}

export function describeAssistantScopes(scopes: readonly string[]) {
  return ASSISTANT_SCOPES.filter((scope) => scopes.includes(scope)).map((scope) => ({
    scope,
    ...ASSISTANT_SCOPE_DETAILS[scope],
  }));
}

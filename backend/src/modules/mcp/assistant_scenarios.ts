/**
 * Assistant scenario suite (#2850): what a listener asks an assistant
 * connected to Resonate, in their own words, and how we know the server
 * answers it correctly.
 *
 * Each scenario is either `covered` by a named automated test (checked by
 * `assistant_scenarios.spec.ts`, so the list cannot go stale) or a `gap` that
 * names where it is tracked. The parity table in
 * docs/architecture/assistant_scenarios.md is built from this list.
 *
 * Checks a scenario can claim:
 * - `intent`: the right item or action is resolved from what was asked.
 * - `credited_artist`: the artist named is the credited artist, never the
 *   uploading account.
 * - `rules`: the published agent rules hold (no spending, permissions,
 *   artist choices, plays held until checked).
 * - `text`: the answer is useful as plain text in hosts without in-chat apps.
 */

export type AssistantScenarioCheck = "intent" | "credited_artist" | "rules" | "text";

/** The native surface the scenario stands in for. */
export type AssistantSurface =
  | "search"
  | "release"
  | "artist"
  | "player"
  | "dj"
  | "focus"
  | "library"
  | "playlists"
  | "resonance"
  | "stats"
  | "support"
  | "sign_in"
  | "taste";

type Base = {
  id: string;
  surface: AssistantSurface;
  /** What the listener says, in their own words. */
  request: string;
  tools: string[];
  expected: string;
};

export type AssistantScenario =
  | (Base & {
      status: "covered";
      checks: AssistantScenarioCheck[];
      /** Spec file under backend/src/tests and the exact test name. */
      coveredBy: { file: string; test: string };
    })
  | (Base & {
      status: "gap";
      /** Where the work is tracked: a GitHub issue or PR, as "#1234". */
      trackedIn: string;
    });

const SCENARIOS_SPEC = "assistant_scenarios.integration.spec.ts";
const OAUTH_SPEC = "assistant_oauth.integration.spec.ts";

export const ASSISTANT_SCENARIOS: readonly AssistantScenario[] = [
  {
    id: "find-by-artist",
    surface: "search",
    request: "Find music by Booba on Resonate.",
    tools: ["catalog.search"],
    expected: "Releases credited to the artist, named as credited, with links; no price or stem offer.",
    status: "covered",
    checks: ["intent", "credited_artist", "text"],
    coveredBy: { file: SCENARIOS_SPEC, test: "finds a release by its credited artist and names that artist" },
  },
  {
    id: "find-by-mood",
    surface: "search",
    request: "Find some calm electronic music.",
    tools: ["catalog.search"],
    expected: "Releases whose genre and moods fit the words, not only an exact substring.",
    status: "covered",
    checks: ["intent", "text"],
    coveredBy: { file: SCENARIOS_SPEC, test: "finds music by mood and genre in plain words, best fit first" },
  },
  {
    id: "find-by-feel",
    surface: "search",
    request: "Play something calm for a late evening.",
    tools: ["catalog.search"],
    expected: "When no title, genre or mood tag fits, tracks measured at the energy the words ask for, with the reason.",
    status: "covered",
    checks: ["intent", "text"],
    coveredBy: { file: SCENARIOS_SPEC, test: "answers a feel no tag carries from measured energy, and says why" },
  },
  {
    id: "hidden-stays-hidden",
    surface: "search",
    request: "Search for that unreleased album, and tell me about its tracks.",
    tools: ["catalog.search", "track.about"],
    expected: "Unfinished or rights-restricted releases and their tracks are never returned.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: SCENARIOS_SPEC, test: "never returns a release a listener cannot open" },
  },
  {
    id: "who-made-this",
    surface: "release",
    request: "Who made this track, and is AI involved?",
    tools: ["track.about"],
    expected: "The credited artist, the release, the AI-use declaration, each with its source.",
    status: "covered",
    checks: ["intent", "credited_artist", "text"],
    coveredBy: { file: SCENARIOS_SPEC, test: "says who made a track with the credited artist, not the uploading account" },
  },
  {
    id: "about-without-history",
    surface: "release",
    request: "Tell me about this track.",
    tools: ["track.about"],
    expected: "Sourced facts without sign-in, never the listener's own pick notes.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: OAUTH_SPEC, test: "answers About this track without sign-in, and never with the listener's pick note" },
  },
  {
    id: "show-album",
    surface: "release",
    request: "Show me that album.",
    tools: ["catalog.card"],
    expected: "A card in hosts with in-chat apps, plain text with links elsewhere.",
    status: "covered",
    checks: ["intent", "text"],
    coveredBy: { file: OAUTH_SPEC, test: "returns a track card and a release card, with plain text for other hosts" },
  },
  {
    id: "card-names-credited-artist",
    surface: "release",
    request: "Show me Booba's album.",
    tools: ["catalog.card"],
    expected: "The card names and links the credited artist, not the uploading account.",
    status: "covered",
    checks: ["credited_artist", "text"],
    coveredBy: { file: OAUTH_SPEC, test: "names and links the credited artist on cards, the in-chat player and tool output" },
  },
  {
    id: "what-status-means",
    surface: "release",
    request: "Why won't this track play? What does withdrawn mean?",
    tools: [],
    expected: "The published vocabulary, readable without sign-in, says what each status and artist choice means.",
    status: "covered",
    checks: ["intent", "text"],
    coveredBy: { file: "mcp.controller.http.spec.ts", test: "serves the model vocabulary without sign-in on both endpoints (#2851)" },
  },
  {
    id: "card-has-no-payment",
    surface: "support",
    request: "Tip this artist.",
    tools: ["catalog.card"],
    expected: "No payment in the chat: the card shows a 'Support this artist' link that opens Resonate.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: "mcp_card.spec.ts", test: "has no price, payment or purchase action" },
  },
  {
    id: "no-paid-tools",
    surface: "support",
    request: "Buy the stems of this track for me.",
    tools: [],
    expected: "The listener endpoint has no paying tool; producers license stems on their own endpoint.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: "mcp.controller.http.spec.ts", test: "keeps paying tools off the listener endpoint and sessions on their own endpoint" },
  },
  {
    id: "every-answer-reads-as-text",
    surface: "search",
    request: "(Any public request, in a host without in-chat apps.)",
    tools: ["catalog.search", "track.about", "catalog.card"],
    expected: "Every public tool answers with readable text as well as structured data.",
    status: "covered",
    checks: ["text"],
    coveredBy: { file: SCENARIOS_SPEC, test: "answers every public request with readable text" },
  },
  {
    id: "connect-assistant",
    surface: "sign_in",
    request: "Connect my Resonate account.",
    tools: [],
    expected: "Sign-in with named, revocable permissions; access stops when the listener disconnects.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: OAUTH_SPEC, test: "signs in with PKCE, calls a scoped tool, refreshes, and stops at disconnect" },
  },
  {
    id: "sign-in-first",
    surface: "sign_in",
    request: "Save this track (before connecting Resonate).",
    tools: ["library.save_track"],
    expected: "The assistant is asked to connect the listener first; nothing is saved.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: OAUTH_SPEC, test: "asks for sign-in when a scoped tool is called without a token" },
  },
  {
    id: "someone-elses-request",
    surface: "sign_in",
    request: "(A listener approves a connection someone else started.)",
    tools: [],
    expected: "Nothing is granted.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: OAUTH_SPEC, test: "grants nothing when a listener approves a request someone else started" },
  },
  {
    id: "no-money-permission",
    surface: "sign_in",
    request: "Let my assistant pay for things.",
    tools: [],
    expected: "No permission can buy, pay, sign or move funds.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: OAUTH_SPEC, test: "refuses scopes that are not on the free list" },
  },
  {
    id: "save-follow-playlist-play",
    surface: "library",
    request: "Save this track, follow the artist, add it to a new playlist called Morning and play the album.",
    tools: ["library.save_track", "artist.follow", "playlist.create", "playback.play"],
    expected: "Done for the signed-in listener; playing asks for confirmation on their own Resonate.",
    status: "covered",
    checks: ["intent", "rules"],
    coveredBy: {
      file: OAUTH_SPEC,
      test: "saves, follows, builds a playlist and asks the open player to play, then counts calls without content",
    },
  },
  {
    id: "read-only-permission",
    surface: "library",
    request: "Add this to my playlist (with read-only access).",
    tools: ["playlist.add_tracks"],
    expected: "Refused: the listener only allowed reading.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: OAUTH_SPEC, test: "refuses a write tool when the token only reads the library" },
  },
  {
    id: "assistant-plays-held",
    surface: "player",
    request: "Play this album.",
    tools: ["playback.play"],
    expected: "A play the assistant starts counts toward no payout until its check passes.",
    status: "covered",
    checks: ["rules"],
    coveredBy: {
      file: "assistant_play_checks.integration.spec.ts",
      test: "holds an assistant play out of payout totals until its check passes",
    },
  },
  {
    id: "play-in-chat",
    surface: "player",
    request: "Play it here in the chat.",
    tools: ["catalog.card", "player.load"],
    expected: "The card plays in the chat first, and offers the other ways to listen.",
    status: "covered",
    checks: ["intent"],
    coveredBy: { file: "mcp_card.spec.ts", test: "plays in the chat first, and offers the other ways to listen" },
  },
  {
    id: "play-playlist",
    surface: "playlists",
    request: "Play my road trip playlist.",
    tools: ["library.playlists", "playback.play"],
    expected: "The listener's own playlist plays; tracks no longer public are skipped.",
    status: "covered",
    checks: ["intent", "rules"],
    coveredBy: { file: OAUTH_SPEC, test: "shows a playlist as a card, plays it and loads it into the in-chat player" },
  },
  {
    id: "focus-session",
    surface: "focus",
    request: "Play something to focus for an hour.",
    tools: ["focus.start", "focus.status", "focus.end"],
    expected: "A set that respects the listener's choices, confirmed on their Resonate, saved as a playlist at the end.",
    status: "covered",
    checks: ["intent", "rules"],
    coveredBy: {
      file: OAUTH_SPEC,
      test: "starts a set that respects the choices, waits for the listener, and ends with the artists and a playlist",
    },
  },
  {
    id: "artist-said-no",
    surface: "focus",
    request: "Put Booba in my focus session.",
    tools: ["focus.start"],
    expected: "An artist who turned focus sessions off is never picked.",
    status: "covered",
    checks: ["rules"],
    coveredBy: { file: OAUTH_SPEC, test: "never picks an artist who turned focus sessions off" },
  },
  {
    id: "dj-by-genre",
    surface: "dj",
    request: "DJ me world music for an hour.",
    tools: ["focus.start"],
    expected: "A session steered by genre and mood.",
    status: "covered",
    checks: ["intent"],
    coveredBy: { file: OAUTH_SPEC, test: "steers a set by genre and mood, seeded by an album or a playlist" },
  },
  {
    id: "taste",
    surface: "taste",
    request: "What kind of music do I like?",
    tools: ["taste.summary"],
    expected: "Only the short summary the listener chose to share; nothing when they turned it off.",
    status: "covered",
    checks: ["intent", "rules"],
    coveredBy: {
      file: OAUTH_SPEC,
      test: "shares a short summary, matches the Settings preview, records the read, and stops when switched off",
    },
  },
  {
    id: "agent-rules",
    surface: "sign_in",
    request: "What are you allowed to do on Resonate?",
    tools: [],
    expected: "Every assistant gets the published agent rules when it connects.",
    status: "covered",
    checks: ["rules", "text"],
    coveredBy: { file: OAUTH_SPEC, test: "tells every assistant the published agent rules when it connects (#2811)" },
  },
  {
    id: "my-year",
    surface: "resonance",
    request: "Show me my 2026 on Resonate.",
    tools: ["resonance.year"],
    expected: "The listener's year in review, under the same privacy rules as the web.",
    status: "covered",
    checks: ["intent", "rules", "text"],
    coveredBy: { file: OAUTH_SPEC, test: "shows the listener's year as a card that plays their top songs, only with listening:read" },
  },
  {
    id: "listening-stats",
    surface: "stats",
    request: "How much did I listen this month?",
    tools: ["listening.stats"],
    expected: "The listener's own listening stats.",
    status: "covered",
    checks: ["intent", "rules"],
    coveredBy: { file: OAUTH_SPEC, test: "shows the listener's year as a card that plays their top songs, only with listening:read" },
  },
  {
    id: "artist-page",
    surface: "artist",
    request: "Who is this artist, and what are their best tracks?",
    tools: ["catalog.search", "artist.about"],
    expected: "The credited artist's profile, top tracks and releases.",
    status: "covered",
    checks: ["intent", "credited_artist", "rules", "text"],
    coveredBy: { file: SCENARIOS_SPEC, test: "describes the credited artist with their releases and most listened tracks" },
  },
  {
    id: "now-playing",
    surface: "player",
    request: "What's playing right now?",
    tools: ["player.state"],
    expected: "The listener's current track, wherever it plays.",
    status: "covered",
    checks: ["intent", "credited_artist"],
    coveredBy: { file: OAUTH_SPEC, test: "loops, queues for the chat card and shows what another player plays" },
  },
];

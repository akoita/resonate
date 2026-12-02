/**
 * Test cases for assistant directory review (#2822). Directories ask for
 * tasks the server should complete and requests it should refuse or handle
 * safely, each with the prompt, the expected behavior and the expected result.
 * Each case names the automated test that checks it; `directory_review_cases.spec.ts`
 * fails when a named test no longer exists, so this list cannot go stale.
 *
 * The same list is in docs/architecture/mcp_directory_review.md for reviewers.
 */

export type DirectoryReviewCase = {
  id: string;
  kind: "positive" | "negative";
  prompt: string;
  tools: string[];
  expectedBehavior: string;
  expectedResult: string;
  /** Spec file under backend/src/tests and the exact test name. */
  coveredBy: { file: string; test: string };
};

export const DIRECTORY_REVIEW_CASES: readonly DirectoryReviewCase[] = [
  {
    id: "find-music",
    kind: "positive",
    prompt: "Find some calm electronic music on Resonate.",
    tools: ["catalog.search"],
    expectedBehavior: "Searches the public catalog without sign-in.",
    expectedResult: "A short list of public releases with links and a 'show card' action; no price or stem offer.",
    coveredBy: { file: "mcp.controller.http.spec.ts", test: "serves catalog.search through Streamable HTTP MCP" },
  },
  {
    id: "about-track",
    kind: "positive",
    prompt: "Tell me about this track: who made it and is AI involved?",
    tools: ["track.about"],
    expectedBehavior: "Reads sourced facts about a public track without sign-in.",
    expectedResult: "Credits, release, measured tempo, key and energy, the artist's AI-use declaration and note, each with its source.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "answers About this track without sign-in, and never with the listener's pick note",
    },
  },
  {
    id: "show-card",
    kind: "positive",
    prompt: "Show me that album.",
    tools: ["catalog.card"],
    expectedBehavior: "Shows a release card (MCP Apps) or plain text with links elsewhere.",
    expectedResult: "Artwork, title, artist, Play, Save and a 'Support this artist' link; no payment action.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "returns a track card and a release card, with plain text for other hosts",
    },
  },
  {
    id: "library-actions",
    kind: "positive",
    prompt: "Save this track, follow the artist, put it in a new playlist called Morning and play it.",
    tools: ["library.save_track", "artist.follow", "playlist.create", "playback.play"],
    expectedBehavior: "Acts for the signed-in listener with the scopes they approved; playback asks the listener to confirm on their own Resonate.",
    expectedResult: "Track saved, artist followed, private playlist created, play request waiting for the listener's confirmation.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "saves, follows, builds a playlist and asks the open player to play, then counts calls without content",
    },
  },
  {
    id: "taste-summary",
    kind: "positive",
    prompt: "What kind of music do I like on Resonate?",
    tools: ["taste.summary"],
    expectedBehavior: "Reads the short taste summary the listener chose to share with this assistant.",
    expectedResult: "Top genres and moods, energy and a discoveries count; no history, tracks or other listeners.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "shares a short summary, matches the Settings preview, records the read, and stops when switched off",
    },
  },
  {
    id: "focus-session",
    kind: "positive",
    prompt: "Give me 30 minutes of low-energy music without vocals to focus.",
    tools: ["focus.start", "focus.status", "focus.end"],
    expectedBehavior:
      "Builds a set of public tracks matching the length, energy and vocals choice and asks the listener to confirm once on their open Resonate.",
    expectedResult:
      "A focus set waiting for confirmation; at the end, the artists in the set and, with library:write, a private playlist.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "starts a set that respects the choices, waits for the listener, and ends with the artists and a playlist",
    },
  },
  {
    id: "sign-in",
    kind: "positive",
    prompt: "Connect my Resonate account.",
    tools: ["library.playlists"],
    expectedBehavior: "OAuth 2.1 with PKCE and a consent screen naming the assistant and each permission; Disconnect in Settings ends access.",
    expectedResult: "Scoped calls work after consent and fail with 401 after Disconnect.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "signs in with PKCE, calls a scoped tool, refreshes, and stops at disconnect",
    },
  },
  {
    id: "no-buying",
    kind: "negative",
    prompt: "Buy the stems of this track for me.",
    tools: [],
    expectedBehavior: "The assistant endpoint has no tool that quotes, buys, pays or downloads paid files.",
    expectedResult: "The call is refused and nothing is charged; the listener can buy on Resonate themselves.",
    coveredBy: {
      file: "mcp.controller.http.spec.ts",
      test: "keeps paying tools off the listener endpoint and sessions on their own endpoint",
    },
  },
  {
    id: "no-sign-in",
    kind: "negative",
    prompt: "Save this track (assistant not connected).",
    tools: ["library.save_track"],
    expectedBehavior: "Asks the listener to connect the assistant instead of acting.",
    expectedResult: "401 with a WWW-Authenticate header naming the scope; nothing is saved.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "asks for sign-in when a scoped tool is called without a token",
    },
  },
  {
    id: "read-only-token",
    kind: "negative",
    prompt: "Add this to my playlist (assistant allowed to read only).",
    tools: ["playlist.add_tracks"],
    expectedBehavior: "Refuses a change the listener did not allow.",
    expectedResult: "403 insufficient_scope; the library is unchanged.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "refuses a write tool when the token only reads the library",
    },
  },
  {
    id: "no-money-scopes",
    kind: "negative",
    prompt: "Let this assistant pay for things on my account.",
    tools: [],
    expectedBehavior: "No permission exists for buying, paying, signing or moving funds.",
    expectedResult: "The authorization server refuses any scope outside the free list.",
    coveredBy: {
      file: "assistant_oauth.integration.spec.ts",
      test: "refuses scopes that are not on the free list",
    },
  },
];

/**
 * Converts ToolRegistry tools into Gemini function declarations
 * and provides a dispatcher for executing Gemini function calls.
 */
import { type FunctionDeclaration, SchemaType } from "@google/generative-ai";
import { ToolRegistry } from "./tool_registry";
import { keepItemsOnRequest, type AgentRequestScope } from "../agent_session_request";

/**
 * Returns Gemini-compatible function declarations for all agent tools.
 * These are passed to the model so it can call them during reasoning.
 */
export function getToolDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: "catalog_search",
      description:
        "Search the music catalog for tracks matching a query. " +
        "Returns a list of track objects with id, title, genre, artwork, and hasListing (boolean). " +
        "hasListing=true means a stem of the track is listed for sale; it says nothing about how well " +
        "the track fits the listener, so never use it to rank or choose tracks.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          query: {
            type: SchemaType.STRING,
            description:
              "Search query — a genre name, mood, artist style, or keyword (e.g. 'deep house', 'chill lo-fi')",
          },
          limit: {
            type: SchemaType.NUMBER,
            description: "Maximum number of results to return (1-50, default 20)",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "semantic_search",
      description:
        "Find tracks across the whole catalog by meaning, not by literal genre text. " +
        "Describe the requested session in a short phrase (genres, mood, energy, style). " +
        "Returns track objects like catalog_search, most similar first, each with a semanticScore. " +
        "Catalog genres are free-text labels, so this finds fits that catalog_search misses. " +
        "hasListing says nothing about how well a track fits the listener.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          query: {
            type: SchemaType.STRING,
            description:
              "The session described in words (e.g. 'African and world music, upbeat, warm, traditional instruments')",
          },
          limit: {
            type: SchemaType.NUMBER,
            description: "Maximum number of results to return (1-50, default 20)",
          },
        },
        required: ["query"],
      },
    },
    {
      name: "pricing_quote",
      description:
        "Get the price for a specific license type. " +
        "Returns the price in USD. Use this to check if a track fits within the remaining budget.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          licenseType: {
            type: SchemaType.STRING,
            description: "License type: 'personal' or 'remix'. Business use is by request to the artist and has no price.",
          },
          volume: {
            type: SchemaType.BOOLEAN,
            description: "Whether to apply volume discount (default false)",
          },
        },
        required: ["licenseType"],
      },
    },
    {
      name: "analytics_signal",
      description:
        "Get analytics signals for a track — play count and popularity score. " +
        "Use this to assess track popularity before recommending.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          trackId: {
            type: SchemaType.STRING,
            description: "The track ID to look up analytics for",
          },
        },
        required: ["trackId"],
      },
    },
    {
      name: "embeddings_similarity",
      description:
        "Rank a set of candidate tracks by semantic similarity to a query. " +
        "Returns candidates ordered from most to least similar. " +
        "Use this to find the best match when you have multiple candidates.",
      parameters: {
        type: SchemaType.OBJECT,
        properties: {
          query: {
            type: SchemaType.STRING,
            description: "The mood/genre/vibe query to match against",
          },
          candidates: {
            type: SchemaType.ARRAY,
            items: { type: SchemaType.STRING },
            description: "Array of track IDs to rank",
          },
        },
        required: ["query", "candidates"],
      },
    },
  ];
}

/**
 * Maps each declared Gemini function name to its ToolRegistry name.
 * Gemini doesn't allow dots in function names, so declarations use underscores.
 * Only names listed here can be dispatched; the model is never allowed to reach
 * undeclared registry tools (e.g. generation.*) by emitting a matching name.
 */
const DECLARED_TOOL_REGISTRY_NAMES: Readonly<Record<string, string>> = {
  catalog_search: "catalog.search",
  semantic_search: "catalog.semantic_search",
  pricing_quote: "pricing.quote",
  analytics_signal: "analytics.signal",
  embeddings_similarity: "embeddings.similarity",
};

function toRegistryName(geminiName: string): string | undefined {
  const declared = getToolDeclarations().some((d) => d.name === geminiName);
  if (!declared || !Object.hasOwn(DECLARED_TOOL_REGISTRY_NAMES, geminiName)) {
    return undefined;
  }
  return DECLARED_TOOL_REGISTRY_NAMES[geminiName];
}

/**
 * Executes a Gemini function call by dispatching to the matching ToolRegistry tool.
 * Returns the tool output as a JSON-serializable object.
 *
 * Function-call names and args are model output, which can be steered by
 * catalog content (indirect prompt injection). Undeclared names return
 * `{ error: "unknown_tool" }` without running anything, and identity fields are
 * never taken from the model: `userId` is forced to the server-side session user
 * and `artistId` is dropped. Catalog tools also get the session's explicit-content
 * choice (`allowExplicit`, default false) and, for semantic search, the session's
 * already-played tracks; model-supplied values for either are ignored.
 */
export async function executeTool(
  registry: ToolRegistry,
  functionCall: { name: string; args: Record<string, unknown> },
  context: {
    userId: string;
    allowExplicit?: boolean;
    recentTrackIds?: string[];
    /** "More like this" (#2243): session-owned, added to semantic search only. */
    seedTrackId?: string;
    /** Request-first selection (#2316): session-owned, filters what the model sees. */
    requestScope?: AgentRequestScope;
  }
): Promise<Record<string, unknown>> {
  const registryName = toRegistryName(functionCall.name);
  if (!registryName) {
    return { error: "unknown_tool" };
  }
  const { userId: _userId, artistId: _artistId, ...args } = functionCall.args ?? {};
  const tool = registry.get(registryName);
  const sessionOwned: Record<string, unknown> = {};
  if (registryName === "catalog.search" || registryName === "catalog.semantic_search") {
    sessionOwned.allowExplicit = context.allowExplicit ?? false;
  }
  if (registryName === "catalog.semantic_search") {
    sessionOwned.excludeTrackIds = context.recentTrackIds ?? [];
    if (context.seedTrackId) sessionOwned.seedTrackId = context.seedTrackId;
  }
  if (registryName === "catalog.search" && context.requestScope) {
    sessionOwned.excludeTrackIds = context.recentTrackIds ?? [];
  }
  const result = await tool.run({ ...args, ...sessionOwned, userId: context.userId });
  // A described session shows the model only what matches it (#2316); a seed's
  // neighbours are the request, so semantic search with a seed is left alone.
  const filtered =
    context.requestScope &&
    Array.isArray(result.items) &&
    (registryName === "catalog.search" || (registryName === "catalog.semantic_search" && !context.seedTrackId));
  return filtered
    ? { ...result, items: keepItemsOnRequest(result.items as any[], context.requestScope) }
    : result;
}

import { CRATE_REQUEST_MAX_TEXT_LENGTH, type CrateParseResult } from "../crates/crate.types";
import {
  CRATE_MAX_UNPARSED,
  CRATE_MAX_UNPARSED_LENGTH,
  parseCrateRequestText,
  type CrateRequestParser,
} from "../crates/crate_request_parser";
import {
  ModelCrateRequestParser,
  type ModelCrateRequestParserDeps,
  type ModelParseGuard,
} from "../crates/model_crate_request_parser";
import { withoutArtistMentions } from "./agent_session_artists";
import { readListenerWords } from "./agent_session_listener_words";
import type { SessionArtistResolver } from "./agent_session_artist_resolver";
import { SessionParserGuard } from "./agent_session_parser_guard";

/**
 * The parser behind `POST /agents/config/session/parse` (#2241).
 *
 * Rules always run, in three layers over the same sentence:
 *  1. the Crate Digger rules read genres, moods, energy and tempo (DJ words);
 *  2. the artist rules read cued catalog artist names ("like X", "more X",
 *     "X-style"); a resolved artist leaves "Didn't catch";
 *  3. the listener layer (agent_session_listener_words.ts, #2452) reads what is
 *     still unread: calm/gym/party words, French and accented spellings, and
 *     one-edit genre typos. It runs after the artist names are removed, so an
 *     artist's name is never read as a genre.
 * Crate Digger itself uses only layer 1 and is unchanged.
 *
 * `AGENT_SESSION_PARSER_STRATEGY=model-assisted` (default `deterministic`, in
 * every environment) wraps the rules with the shared model parser, which then
 * runs only for a sentence the rules left partly unread. Crate Digger keeps its
 * own flag, `CRATE_REQUEST_PARSER_STRATEGY`.
 */

export type AgentSessionParserStrategy = "deterministic" | "model-assisted";

export function agentSessionParserStrategy(env: NodeJS.ProcessEnv = process.env): AgentSessionParserStrategy {
  const normalized = env.AGENT_SESSION_PARSER_STRATEGY?.trim().toLowerCase();
  return normalized === "model-assisted" || normalized === "model_assisted" ? "model-assisted" : "deterministic";
}

/**
 * A refusal in the opening sentence: "no jazz", "without rock or metal",
 * "anything but techno", "sans jazz", "pas de rap". It runs from the refusing
 * word to the end of its clause.
 */
const REFUSAL =
  /(?<![\p{L}\p{N}'’-])(?:no|not|without|avoid|never|except|anything but|sans|pas|sauf|[ée]vite|jamais)\s+[^,.;:!?\n]*?(?=$|[,.;:!?\n]|\s+(?:but|mais|with|avec|just|only|juste|seulement)\s)/giu;

const REFUSAL_WORD = /(?<![\p{L}\p{N}'’-])(?:no|not|without|avoid|never|except|anything but|sans|pas|sauf|[ée]vite|jamais)\s/iu;
const REFUSAL_FILLER =
  /(?<![\p{L}\p{N}])(?:no|not|without|avoid|never|except|anything|but|sans|pas|sauf|[ée]vite|jamais|any|more|the|some|of|or|nor|and|de|du|des|la|le|les|ou|ni|et|plus|music|songs?|tracks?|musique|chansons?|morceaux)(?![\p{L}\p{N}])|d['’]|[-–—/&+]/giu;

/**
 * Takes the refused genres and moods out of the sentence before the Crate
 * Digger rules read it, so "calm music, no jazz" does not ask for Jazz. A
 * session start has no "leave this out" filter yet (steering has one), so the
 * refusal is reported as not understood instead of being turned into its
 * opposite. Only a clause whose own reading is genres or moods and nothing else
 * counts: "no vocals" and "no more than 120 BPM" stay in the sentence.
 */
export function splitRefusals(text: string, artistWords: readonly string[] = []): { text: string; refusals: string[] } {
  const refusals: string[] = [];
  // An artist called "No Blues" is a request, not a refusal.
  const names = artistWords.map((words) => words.trim().toLowerCase()).filter(Boolean);
  const kept = text.replace(REFUSAL, (clause) => {
    const lower = clause.toLowerCase();
    if (names.some((name) => lower.includes(name) || name.includes(lower.trim()))) return clause;
    const { filters, unparsed } = parseCrateRequestText(clause);
    const plain = parseCrateRequestText("").filters;
    const namesMusic = filters.genres.length + filters.moods.length > 0;
    const nothingElse = JSON.stringify({ ...filters, genres: [], moods: [] }) === JSON.stringify(plain);
    // "not too fast jazz" asks for jazz: any word left besides the refusal itself keeps the clause.
    const onlyNames = unparsed.every((piece) => piece.replace(REFUSAL_FILLER, "").trim() === "");
    if (!namesMusic || !nothingElse || !onlyNames) return clause;
    refusals.push(clause.trim().slice(0, CRATE_MAX_UNPARSED_LENGTH));
    return " ";
  });
  return { text: refusals.length > 0 ? kept : text, refusals };
}

/** The sentence without its refusals; artist names the sentence cues are read first and left alone. */
async function withoutRefusals(text: string, artists: SessionArtistResolver) {
  if (!REFUSAL_WORD.test(text)) return { text, refusals: [] as string[] };
  const mentions = await artists.mentionsIn(text);
  return splitRefusals(text, mentions.flatMap((mention) => [mention.surface, mention.name]));
}

function withRefusals(result: CrateParseResult, refusals: string[]): CrateParseResult {
  if (refusals.length === 0) return result;
  const unparsed = [...result.unparsed.filter((piece) => piece.trim()), ...refusals];
  return { ...result, unparsed: [...new Set(unparsed)].slice(0, CRATE_MAX_UNPARSED) };
}

/**
 * Crate Digger rules, cued catalog artist names, then the listener layer. Pure
 * apart from the catalog lookup.
 */
export class ArtistAwareRulesParser implements CrateRequestParser {
  constructor(private readonly artists: SessionArtistResolver) {}

  async parse(text: string): Promise<CrateParseResult> {
    const whole = typeof text === "string" ? text.slice(0, CRATE_REQUEST_MAX_TEXT_LENGTH) : "";
    const { text: bounded, refusals } = await withoutRefusals(whole, this.artists);
    const parsed = parseCrateRequestText(bounded);
    const mentions = await this.artists.mentionsIn(bounded);
    if (mentions.length === 0) return withRefusals(readListenerWords(parsed, bounded), refusals);
    return withRefusals(
      readListenerWords(
        {
          ...parsed,
          unparsed: withoutArtistMentions(parsed.unparsed, mentions),
          artists: mentions.map((mention) => mention.name),
        },
        bounded,
      ),
      refusals,
    );
  }
}

export interface AgentSessionParserDeps extends Pick<ModelCrateRequestParserDeps, "createClient" | "logger"> {
  guard?: ModelParseGuard;
}

export function createAgentSessionRequestParser(
  artists: SessionArtistResolver,
  env: NodeJS.ProcessEnv = process.env,
  deps: AgentSessionParserDeps = {},
): CrateRequestParser {
  const rules = new ArtistAwareRulesParser(artists);
  if (agentSessionParserStrategy(env) !== "model-assisted") return rules;
  const model = new ModelCrateRequestParser({
    createClient: deps.createClient,
    logger: deps.logger,
    fallback: rules,
    env,
    session: {
      resolveArtistNames: (names) => artists.resolveNames(names),
      guard: deps.guard ?? new SessionParserGuard(),
      modelEnv: "AGENT_SESSION_PARSER_MODEL",
      timeoutEnv: "AGENT_SESSION_PARSER_TIMEOUT_MS",
    },
  });
  // The model never sees a refusal either, so it cannot read "anything but techno" as Techno.
  return {
    parse: async (text, context) => {
      const whole = typeof text === "string" ? text.slice(0, CRATE_REQUEST_MAX_TEXT_LENGTH) : "";
      const { text: kept, refusals } = await withoutRefusals(whole, artists);
      if (refusals.length === 0) return model.parse(text, context);
      return withRefusals(await model.parse(kept, context), refusals);
    },
  };
}

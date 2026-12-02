import { createHash } from "crypto";
import { Logger } from "@nestjs/common";
import { GoogleGenerativeAI, SchemaType, type ResponseSchema } from "@google/generative-ai";
import { ModelCallGuard, type SessionParserGuardLimits } from "../agents/agent_session_parser_guard";
import { TRACK_ARTIST_NOTE_MAX_LENGTH } from "./track_artist_note";
import { acceptModelNote, draftTrackNoteByRules, type TrackNoteAssistFacts, type TrackNoteDraft } from "./track_note_assist";

/**
 * Drafts a note for an artist's track (#2798).
 *
 * Rules always draft first, and their draft is the answer unless
 * `ARTIST_NOTE_ASSIST_STRATEGY=model` (default `rules`, the off switch) and a
 * key is configured. The model only rewrites the same stored facts into one
 * short note; its reply is untrusted and checked ({@link acceptModelNote}: note
 * rules, and no number that is not a stored fact). A missing key, timeout,
 * provider error, rejected reply or an exhausted budget all keep the rules
 * draft. Mood tags always come from the rules.
 *
 * Cost guard: per-user daily and per-minute budgets and a global daily breaker
 * (`ARTIST_NOTE_ASSIST_USER_DAILY_LIMIT`, `..._USER_BURST_LIMIT`,
 * `..._GLOBAL_DAILY_LIMIT`), and a memory-only cache keyed by the facts.
 */

export type TrackNoteAssistStrategy = "rules" | "model";

export function trackNoteAssistStrategy(env: NodeJS.ProcessEnv = process.env): TrackNoteAssistStrategy {
  return env.ARTIST_NOTE_ASSIST_STRATEGY?.trim().toLowerCase() === "model" ? "model" : "rules";
}

export const DEFAULT_NOTE_ASSIST_USER_DAILY_LIMIT = 20;
export const DEFAULT_NOTE_ASSIST_USER_BURST_LIMIT = 5;
export const DEFAULT_NOTE_ASSIST_GLOBAL_DAILY_LIMIT = 1_000;

function limit(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

export function trackNoteAssistLimits(env: NodeJS.ProcessEnv = process.env): SessionParserGuardLimits {
  return {
    userDaily: limit(env.ARTIST_NOTE_ASSIST_USER_DAILY_LIMIT, DEFAULT_NOTE_ASSIST_USER_DAILY_LIMIT),
    userBurst: limit(env.ARTIST_NOTE_ASSIST_USER_BURST_LIMIT, DEFAULT_NOTE_ASSIST_USER_BURST_LIMIT),
    globalDaily: limit(env.ARTIST_NOTE_ASSIST_GLOBAL_DAILY_LIMIT, DEFAULT_NOTE_ASSIST_GLOBAL_DAILY_LIMIT),
  };
}

/** The only thing the assistant needs from a provider; faked in tests. */
export interface TrackNoteModelClient {
  draft(input: { model: string; systemInstruction: string; prompt: string; signal: AbortSignal }): Promise<string>;
}

const RESPONSE_SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: { note: { type: SchemaType.STRING } },
  required: ["note"],
};

export function createGoogleTrackNoteModelClient(apiKey: string): TrackNoteModelClient {
  return {
    async draft({ model, systemInstruction, prompt, signal }) {
      const generative = new GoogleGenerativeAI(apiKey).getGenerativeModel({
        model,
        systemInstruction,
        generationConfig: { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA },
      });
      const response = await generative.generateContent(prompt, { signal });
      return response.response.text();
    },
  };
}

const SYSTEM_INSTRUCTION = [
  "You help a musician draft a short note about one of their own tracks, shown to listeners before it plays.",
  `Reply with JSON only: {"note": "..."}, at most ${TRACK_ARTIST_NOTE_MAX_LENGTH} characters, plain text, no links, no hashtags, no emoji.`,
  "Use only the facts given. Never add a fact, number, place, person, award, story or feeling that is not in them.",
  "Leave out any fact that is null. Write in the third person about the track, warm and simple.",
].join(" ");

const DEFAULT_MODEL = "gemini-3-flash-preview";
const DEFAULT_TIMEOUT_MS = 4_000;

export interface TrackNoteAssistantDeps {
  env?: NodeJS.ProcessEnv;
  createClient?: (apiKey: string) => TrackNoteModelClient;
  guard?: ModelCallGuard<string>;
  logger?: Pick<Logger, "warn">;
}

export class TrackNoteAssistant {
  private readonly env: NodeJS.ProcessEnv;
  private readonly createClient: (apiKey: string) => TrackNoteModelClient;
  private readonly guard: ModelCallGuard<string>;
  private readonly logger: Pick<Logger, "warn">;

  constructor(deps: TrackNoteAssistantDeps = {}) {
    this.env = deps.env ?? process.env;
    this.createClient = deps.createClient ?? createGoogleTrackNoteModelClient;
    this.guard = deps.guard ?? new ModelCallGuard<string>(trackNoteAssistLimits(this.env));
    this.logger = deps.logger ?? new Logger(TrackNoteAssistant.name);
  }

  async draft(facts: TrackNoteAssistFacts, userId: string): Promise<TrackNoteDraft> {
    const rules = draftTrackNoteByRules(facts);
    // Too little to go on: a model would only pad it, so the plain draft stands.
    if (rules.thin || trackNoteAssistStrategy(this.env) !== "model") return rules;
    const apiKey = this.env.GOOGLE_AI_API_KEY?.trim();
    if (!apiKey) return rules;

    const model = this.env.ARTIST_NOTE_ASSIST_MODEL?.trim() || DEFAULT_MODEL;
    const promptFacts = { ...facts, releaseMoods: undefined };
    const prompt = JSON.stringify({ facts: promptFacts });
    const key = createHash("sha256").update(`${model}\0${prompt}`).digest("hex");
    const remembered = this.guard.recall(key);
    if (remembered) return { ...rules, note: remembered, draftedBy: "model" };
    if (!this.guard.admit(userId)) return rules;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const raw = await this.createClient(apiKey).draft({ model, systemInstruction: SYSTEM_INSTRUCTION, prompt, signal: controller.signal });
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
      const note = acceptModelNote((parsed as { note?: unknown } | null)?.note, facts);
      if (!note) {
        this.logger.warn("Track note draft from the model was rejected; using rules: invalid_output");
        return rules;
      }
      this.guard.remember(key, note);
      return { ...rules, note, draftedBy: "model" };
    } catch {
      this.logger.warn(`Track note draft from the model failed; using rules: ${controller.signal.aborted ? "timeout" : "provider_error"}`);
      return rules;
    } finally {
      clearTimeout(timer);
    }
  }
}

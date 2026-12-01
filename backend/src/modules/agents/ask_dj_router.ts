import { createHash } from "crypto";
import { Logger } from "@nestjs/common";
import { GoogleGenerativeAI, SchemaType, type ResponseSchema } from "@google/generative-ai";
import {
  ASK_DJ_INTENTS,
  ASK_DJ_TEXT_MAX_LENGTH,
  ASK_DJ_TOPICS,
  routeAskDjByRules,
  sanitizeAskDjRoute,
  type AskDjContext,
  type AskDjRoute,
  type AskDjRouteOutcome,
} from "./ask_dj";
import { ModelCallGuard, type SessionParserGuardLimits } from "./agent_session_parser_guard";

/**
 * Routes an "Ask the DJ" sentence (#2773).
 *
 * Rules always run first and route the common cases. With
 * `AGENT_ASK_DJ_ROUTER_STRATEGY=model` (default `rules`, the off switch), a
 * small model is asked to route only what the rules left `unclear`. The model
 * only picks an intent and question topics from fixed lists; it never writes an
 * answer. Its reply is untrusted and validated; a missing key, timeout,
 * provider error, malformed reply or an exhausted budget all keep the rules'
 * route.
 *
 * Cost guard: per-listener daily and per-minute budgets and a global daily
 * breaker (`AGENT_ASK_DJ_USER_DAILY_LIMIT`, `..._USER_BURST_LIMIT`,
 * `..._GLOBAL_DAILY_LIMIT`), and a memory-only cache of routes by the hash of
 * the normalized sentence. Privacy: the sentence is never stored or logged;
 * failures log a fixed reason code.
 */

export type AskDjRouterStrategy = "rules" | "model";
export type AskDjRoutedBy = "rules" | "model";
export type { AskDjRouteOutcome } from "./ask_dj";

export function askDjRouterStrategy(env: NodeJS.ProcessEnv = process.env): AskDjRouterStrategy {
  return env.AGENT_ASK_DJ_ROUTER_STRATEGY?.trim().toLowerCase() === "model" ? "model" : "rules";
}

export const DEFAULT_ASK_DJ_USER_DAILY_LIMIT = 40;
export const DEFAULT_ASK_DJ_USER_BURST_LIMIT = 8;
export const DEFAULT_ASK_DJ_GLOBAL_DAILY_LIMIT = 5_000;

function limit(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value && Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

export function askDjGuardLimits(env: NodeJS.ProcessEnv = process.env): SessionParserGuardLimits {
  return {
    userDaily: limit(env.AGENT_ASK_DJ_USER_DAILY_LIMIT, DEFAULT_ASK_DJ_USER_DAILY_LIMIT),
    userBurst: limit(env.AGENT_ASK_DJ_USER_BURST_LIMIT, DEFAULT_ASK_DJ_USER_BURST_LIMIT),
    globalDaily: limit(env.AGENT_ASK_DJ_GLOBAL_DAILY_LIMIT, DEFAULT_ASK_DJ_GLOBAL_DAILY_LIMIT),
  };
}

/** The only thing the router needs from a provider; faked in tests. */
export interface AskDjModelClient {
  route(input: { model: string; systemInstruction: string; prompt: string; signal: AbortSignal }): Promise<string>;
}

const RESPONSE_SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    intent: { type: SchemaType.STRING, format: "enum", enum: [...ASK_DJ_INTENTS] },
    topics: {
      type: SchemaType.ARRAY,
      items: { type: SchemaType.STRING, format: "enum", enum: [...ASK_DJ_TOPICS] },
    },
  },
  required: ["intent", "topics"],
};

export function createGoogleAskDjModelClient(apiKey: string): AskDjModelClient {
  return {
    async route({ model, systemInstruction, prompt, signal }) {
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
  "You route one sentence a listener typed to a music app's DJ. Reply with JSON only.",
  "intent: start (wants a new listening session or different music), steer (adjust the live session: tempo, energy, more or less of a genre or artist),",
  "ask (a question about the track playing now), playlist (make or save a playlist from the session), remember (wants the app to remember a lasting preference about them), unclear (none of these).",
  "topics, only for ask: what the question is about, from the allowed list; an empty list when none fits.",
  "Never answer the question. Never add text outside the JSON.",
].join(" ");

const DEFAULT_MODEL = "gemini-3-flash-preview";
const DEFAULT_TIMEOUT_MS = 2_500;
const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 8_000;

export interface AskDjRouterDeps {
  env?: NodeJS.ProcessEnv;
  createClient?: (apiKey: string) => AskDjModelClient;
  guard?: ModelCallGuard<AskDjRoute>;
  logger?: Pick<Logger, "warn">;
}

export class AskDjRouter {
  private readonly env: NodeJS.ProcessEnv;
  private readonly createClient: (apiKey: string) => AskDjModelClient;
  private readonly guard: ModelCallGuard<AskDjRoute>;
  private readonly logger: Pick<Logger, "warn">;

  constructor(deps: AskDjRouterDeps = {}) {
    this.env = deps.env ?? process.env;
    this.createClient = deps.createClient ?? createGoogleAskDjModelClient;
    this.guard = deps.guard ?? new ModelCallGuard<AskDjRoute>(askDjGuardLimits(this.env));
    this.logger = deps.logger ?? new Logger(AskDjRouter.name);
  }

  async route(
    text: string,
    context: AskDjContext,
    userId: string | undefined,
  ): Promise<AskDjRoute & { routedBy: AskDjRoutedBy; routeOutcome: AskDjRouteOutcome }> {
    const rules = routeAskDjByRules(text, context);
    if (rules.intent !== "unclear") return { ...rules, routedBy: "rules", routeOutcome: "rules" };
    if (askDjRouterStrategy(this.env) !== "model") return { ...rules, routedBy: "rules", routeOutcome: "off" };

    const apiKey = this.env.GOOGLE_AI_API_KEY?.trim();
    if (!apiKey) return { ...rules, routedBy: "rules", routeOutcome: "off" };

    const bounded = text.slice(0, ASK_DJ_TEXT_MAX_LENGTH);
    const model = this.env.AGENT_ASK_DJ_ROUTER_MODEL?.trim() || DEFAULT_MODEL;
    // The live-session flag changes what a sentence can mean, so it is part of the key.
    const key = createHash("sha256")
      .update(`${model}\0${context.sessionLive ? 1 : 0}${context.hasCurrentTrack ? 1 : 0}\0${bounded.toLowerCase().replace(/\s+/g, " ").trim()}`)
      .digest("hex");
    const remembered = this.guard.recall(key);
    if (remembered) return { ...remembered, routedBy: "model", routeOutcome: "cache" };
    // Over budget is not an error: the rules' route stands.
    if (!this.guard.admit(userId)) return { ...rules, routedBy: "rules", routeOutcome: "limit" };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs());
    try {
      const raw = await this.createClient(apiKey).route({
        model,
        systemInstruction: SYSTEM_INSTRUCTION,
        prompt: JSON.stringify({
          sentence: bounded,
          sessionLive: context.sessionLive,
          trackPlaying: context.hasCurrentTrack,
          allowedTopics: ASK_DJ_TOPICS,
        }),
        signal: controller.signal,
      });
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
      const route = sanitizeAskDjRoute(parsed);
      if (!route) {
        this.logger.warn("Ask the DJ model routing failed; using rules: invalid_output");
        return { ...rules, routedBy: "rules", routeOutcome: "fallback" };
      }
      // A steer needs a live session; without one the sentence starts a session instead.
      const grounded: AskDjRoute = route.intent === "steer" && !context.sessionLive ? { intent: "start", topics: [] } : route;
      this.guard.remember(key, grounded);
      return { ...grounded, routedBy: "model", routeOutcome: "model" };
    } catch {
      this.logger.warn(
        `Ask the DJ model routing failed; using rules: ${controller.signal.aborted ? "timeout" : "provider_error"}`,
      );
      return { ...rules, routedBy: "rules", routeOutcome: "fallback" };
    } finally {
      clearTimeout(timer);
    }
  }

  private timeoutMs(): number {
    const parsed = Number(this.env.AGENT_ASK_DJ_ROUTER_TIMEOUT_MS);
    if (!this.env.AGENT_ASK_DJ_ROUTER_TIMEOUT_MS || !Number.isFinite(parsed)) return DEFAULT_TIMEOUT_MS;
    return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, parsed));
  }
}

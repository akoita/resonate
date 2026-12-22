import type { AiDisclosure } from "./api";

/**
 * ADR-BM-5 amendment (2026-12-05): fully AI-generated music (AI disclosure
 * level `all`) is free to make, play and share, but it is never sold. The
 * server refuses every sale with `fully_ai_not_paid`; the web app hides buy,
 * list and price controls for it instead of letting a request fail.
 */

/** Short reason shown where a buy, list or price control would be. */
export const FULLY_AI_NOT_FOR_SALE_LABEL = "Not for sale";
export const FULLY_AI_NOT_FOR_SALE_REASON =
  "Fully AI-generated music is free to play and share on Resonate, but it is never sold.";

/** The declaration of a track made with Resonate's own generator: always fully AI. */
export const FULLY_AI_GENERATED: AiDisclosure = {
  level: "all",
  containsAI: "All",
  facets: [],
  source: "resonate_native",
};

/**
 * True when the AI disclosure (an object with `level`, or a bare level
 * string in any case) says the music is fully AI-generated.
 */
export function isFullyAiGenerated(
  disclosure: { level?: string | null } | string | null | undefined,
): boolean {
  const level = typeof disclosure === "string" ? disclosure : disclosure?.level;
  return typeof level === "string" && level.trim().toLowerCase() === "all";
}

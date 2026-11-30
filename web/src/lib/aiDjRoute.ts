/**
 * Where the AI DJ lives (#2746): its own page, reached from the sidebar, the
 * Home card and every "AI DJ" link. `/agent` and the old Home anchor
 * (`/#ai-dj`) lead here too.
 */
export const AI_DJ_HREF = "/dj";

/** Query parameter a link uses to open the AI DJ with one starter chosen. */
export const AI_DJ_STARTER_PARAM = "starter";

/** The AI DJ page with the starter `intent` chosen (the listener still presses Start). */
export function aiDjStarterHref(intent: string): string {
  return `${AI_DJ_HREF}?${AI_DJ_STARTER_PARAM}=${encodeURIComponent(intent)}`;
}

/** The starter intent a URL search string asks for, or null. */
export function starterIntentFrom(search: string): string | null {
  const value = new URLSearchParams(search).get(AI_DJ_STARTER_PARAM)?.trim();
  return value ? value.slice(0, 64) : null;
}

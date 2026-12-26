/**
 * How the player moves from one track to the next. Kept on this device.
 *
 * - `off`: the next track starts when the current one ends.
 * - `gentle`: a short equal-power blend, a few seconds long.
 * - `long`: a longer blend when tempo and key suit it, a short one when not.
 * - `parts`: like `long`, and when the outgoing track has separated parts its
 *   beat and bass leave first while its voice and melody carry over.
 */
export const FLOW_MODES = ["off", "gentle", "long", "parts"] as const;
export type FlowMode = (typeof FLOW_MODES)[number];

export const FLOW_MODE_STORAGE_KEY = "resonate.player.flow.v1";
export const DEFAULT_FLOW_MODE: FlowMode = "gentle";

export function isFlowMode(value: unknown): value is FlowMode {
  return typeof value === "string" && (FLOW_MODES as readonly string[]).includes(value);
}

export function readFlowMode(): FlowMode {
  try {
    const saved = window.localStorage.getItem(FLOW_MODE_STORAGE_KEY);
    return isFlowMode(saved) ? saved : DEFAULT_FLOW_MODE;
  } catch {
    return DEFAULT_FLOW_MODE;
  }
}

export function writeFlowMode(mode: FlowMode): void {
  try {
    window.localStorage.setItem(FLOW_MODE_STORAGE_KEY, mode);
  } catch {
    // Storage blocked: the choice lasts for this visit only.
  }
}

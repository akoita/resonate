import { API_BASE } from "../api";
import { UNKNOWN_FLOW_FACTS, type FlowFacts } from "./flowPlan";

/**
 * Measured tempo, key and energy of catalog tracks, and the order in which a
 * list of them flows. Facts do not change while a page is open, so they are
 * kept for the visit; a track the server has no facts for is remembered as
 * unknown and not asked for again.
 */

export const FLOW_MAX_TRACKS = 200;

type FlowResponse = {
  tracks: Array<{ trackId: string; tempoBpm: number | null; camelot: string | null; energy: number | null }>;
  order: string[];
};

const cache = new Map<string, FlowFacts>();

async function requestFlow(trackIds: string[], signal?: AbortSignal): Promise<FlowResponse | null> {
  try {
    const response = await fetch(`${API_BASE}/catalog/tracks/flow`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackIds }),
      signal,
    });
    if (!response.ok) return null;
    const body = (await response.json()) as Partial<FlowResponse>;
    return { tracks: Array.isArray(body.tracks) ? body.tracks : [], order: Array.isArray(body.order) ? body.order : [] };
  } catch {
    return null;
  }
}

function remember(trackIds: string[], response: FlowResponse) {
  for (const id of trackIds) cache.set(id, UNKNOWN_FLOW_FACTS);
  for (const row of response.tracks) {
    cache.set(row.trackId, { tempoBpm: row.tempoBpm, camelot: row.camelot, energy: row.energy });
  }
}

function distinct(trackIds: readonly (string | null | undefined)[]): string[] {
  return [...new Set(trackIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
}

/** Facts already known for a track, without asking the server. */
export function knownFlowFacts(trackId: string | null | undefined): FlowFacts | null {
  return trackId ? cache.get(trackId) ?? null : null;
}

/**
 * Facts for each catalog track id, asking the server only for the ones not
 * seen yet. A failed request leaves those ids out of the answer so that a
 * later call tries again.
 */
export async function loadFlowFacts(
  trackIds: readonly (string | null | undefined)[],
  signal?: AbortSignal,
): Promise<Map<string, FlowFacts>> {
  const ids = distinct(trackIds);
  const missing = ids.filter((id) => !cache.has(id));
  for (let start = 0; start < missing.length; start += FLOW_MAX_TRACKS) {
    const batch = missing.slice(start, start + FLOW_MAX_TRACKS);
    const response = await requestFlow(batch, signal);
    if (response) remember(batch, response);
  }
  const facts = new Map<string, FlowFacts>();
  for (const id of ids) {
    const known = cache.get(id);
    if (known) facts.set(id, known);
  }
  return facts;
}

/**
 * The given catalog track ids in the order that flows, or null when the
 * server could not be asked or the list is longer than one request allows.
 */
export async function loadFlowOrder(trackIds: readonly string[]): Promise<string[] | null> {
  const ids = distinct(trackIds);
  if (ids.length < 2 || ids.length > FLOW_MAX_TRACKS) return null;
  const response = await requestFlow(ids);
  if (!response) return null;
  remember(ids, response);
  const order = response.order.filter((id) => ids.includes(id));
  return order.length === ids.length && new Set(order).size === ids.length ? order : null;
}

/** Test seam. */
export function clearFlowFactsCache() {
  cache.clear();
}

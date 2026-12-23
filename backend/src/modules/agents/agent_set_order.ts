/**
 * Play order of an AI DJ batch. Selection decides WHICH tracks play; this only
 * decides the order they play in, so nothing is added, dropped or re-scored.
 *
 *  - The first track never moves: it is the best match, and may already be playing.
 *  - The same artist does not play twice in a row when the batch allows it.
 *  - With `flow`, the next track is the smoothest step in energy and measured
 *    tempo among the next few in rank order, so relevance still leads.
 *  - Groups (request tiers) stay in order: a match never moves behind a track
 *    outside the request.
 *
 * Pure and deterministic. This is order only, not mixing (#1971).
 */
export interface SetOrderFacts {
  artistKey: string;
  /** Lower plays first; tracks only move inside their group. */
  group?: number;
  energyBand?: string | null;
  /** Measured tempo only: an inferred tempo is a guess and must not steer the order. */
  tempoBpm?: number | null;
}

/** How many of the next ranked tracks compete for the next place. */
const FLOW_WINDOW = 5;
/** Cost of taking a track one place ahead of its rank, in energy-band steps. */
const RANK_STEP_COST = 0.35;
/** A tempo change of this many BPM costs as much as one energy band. */
const TEMPO_STEP_BPM = 40;
const TEMPO_COST_CAP = 1.5;

const ENERGY_LEVEL: Readonly<Record<string, number>> = { low: 0, medium: 1, high: 2 };

function stepCost(from: SetOrderFacts, to: SetOrderFacts): number {
  const fromEnergy = ENERGY_LEVEL[from.energyBand ?? ""];
  const toEnergy = ENERGY_LEVEL[to.energyBand ?? ""];
  const energy = fromEnergy !== undefined && toEnergy !== undefined ? Math.abs(fromEnergy - toEnergy) : 0;
  const tempo =
    typeof from.tempoBpm === "number" && typeof to.tempoBpm === "number"
      ? Math.min(TEMPO_COST_CAP, Math.abs(from.tempoBpm - to.tempoBpm) / TEMPO_STEP_BPM)
      : 0;
  return energy + tempo;
}

export function orderSet<T>(
  items: readonly T[],
  factsOf: (item: T) => SetOrderFacts,
  options: { flow: boolean },
): T[] {
  if (items.length < 3) return [...items];
  const entries = items.map((item) => ({ item, facts: factsOf(item) }));
  const groupOf = (entry: (typeof entries)[number]) => entry.facts.group ?? 0;
  const [first, ...others] = entries;
  const ordered = [first];

  for (const group of [...new Set(others.map(groupOf))].sort((a, b) => a - b)) {
    const remaining = others.filter((entry) => groupOf(entry) === group);
    while (remaining.length > 0) {
      const last = ordered[ordered.length - 1].facts;
      const counts = new Map<string, number>();
      for (const { facts } of remaining) counts.set(facts.artistKey, (counts.get(facts.artistKey) ?? 0) + 1);
      // An artist holding more than half of what is left has to play now, or two
      // of their tracks end up next to each other later.
      const overdue = [...counts].find(([key, count]) => key !== last.artistKey && count * 2 > remaining.length)?.[0];
      const spaced = remaining.filter(({ facts }) =>
        overdue !== undefined ? facts.artistKey === overdue : facts.artistKey !== last.artistKey,
      );
      const choices = spaced.length > 0 ? spaced : remaining;
      let next = choices[0];
      if (options.flow) {
        let best = Number.POSITIVE_INFINITY;
        choices.slice(0, FLOW_WINDOW).forEach((entry, index) => {
          const cost = stepCost(last, entry.facts) + index * RANK_STEP_COST;
          if (cost < best) {
            best = cost;
            next = entry;
          }
        });
      }
      ordered.push(next);
      remaining.splice(remaining.indexOf(next), 1);
    }
  }
  return ordered.map(({ item }) => item);
}

/** A stable 32-bit number for a seed and an id (FNV-1a), to break exact ties without favouring upload order. */
export function tieBreakRank(seed: string, id: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${id}`) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193);
  }
  // Final mix: ids that differ only in the last character must not land in order.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return (hash ^ (hash >>> 13)) >>> 0;
}

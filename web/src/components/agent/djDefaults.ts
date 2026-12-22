import type { AgentConfig } from "../../lib/api";

/**
 * The DJ a first session starts with (#3028). It has no saved vibes, so what
 * the listener tapped is all it goes by. The budget is unused by listening
 * sessions (ADR-TE-1), but the config contract requires one.
 */
export const DEFAULT_DJ = { name: "My DJ", vibes: [] as string[], monthlyCapUsd: 10 };

/** The listener has neither named this DJ nor told it their vibes. */
export function isUnnamedDj(config: Pick<AgentConfig, "name" | "vibes">): boolean {
    return config.name === DEFAULT_DJ.name && config.vibes.length === 0;
}

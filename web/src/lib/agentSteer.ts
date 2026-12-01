import type { AgentSessionSteer } from "./api";

/**
 * The chip's words for a live-session steer (#2772), in a fixed order:
 * "Slower, calmer, no drill". Mirrors the server's label so a steer restored
 * after a reload reads the same as when it was made.
 */
export function steerChipLabel(steer: AgentSessionSteer | null | undefined): string | null {
    if (!steer) return null;
    const parts: string[] = [];
    if (steer.kinds.includes("tempo_down")) parts.push("slower");
    if (steer.kinds.includes("tempo_up")) parts.push("faster");
    if (steer.kinds.includes("energy_down")) parts.push("calmer");
    if (steer.kinds.includes("energy_up")) parts.push("more energy");
    if (steer.seedTrackId) parts.push("more like this track");
    for (const name of steer.likeArtists ?? []) parts.push(`more like ${name}`);
    for (const genre of steer.excludeGenres ?? []) parts.push(`no ${genre}`);
    for (const name of steer.excludeArtistNames ?? []) parts.push(`no ${name}`);
    if (parts.length === 0) return null;
    const label = parts.join(", ");
    return label.charAt(0).toUpperCase() + label.slice(1);
}

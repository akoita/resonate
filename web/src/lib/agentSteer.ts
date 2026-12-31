import type { AgentSessionSteer } from "./api";
import type { Translator } from "../i18n/translator";

/**
 * The chip's words for a live-session steer (#2772), in a fixed order:
 * "Slower, calmer, no drill". Worded here, never from the server's
 * English label, so it reads in the listener's language and the same after a reload.
 */
export function steerChipLabel(steer: AgentSessionSteer | null | undefined, t: Translator<"Dj">): string | null {
    if (!steer) return null;
    const parts: string[] = [];
    if (steer.kinds.includes("tempo_down")) parts.push(t("steer.chip.slower"));
    if (steer.kinds.includes("tempo_up")) parts.push(t("steer.chip.faster"));
    if (steer.kinds.includes("energy_down")) parts.push(t("steer.chip.calmer"));
    if (steer.kinds.includes("energy_up")) parts.push(t("steer.chip.moreEnergy"));
    if (steer.seedTrackId) parts.push(t("steer.chip.likeTrack"));
    for (const name of steer.likeArtists ?? []) parts.push(t("steer.chip.likeName", { name }));
    for (const genre of steer.excludeGenres ?? []) parts.push(t("steer.chip.without", { name: genre }));
    for (const name of steer.excludeArtistNames ?? []) parts.push(t("steer.chip.without", { name }));
    if (parts.length === 0) return null;
    const label = parts.join(", ");
    return label.charAt(0).toUpperCase() + label.slice(1);
}

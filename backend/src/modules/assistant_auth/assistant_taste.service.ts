import { Injectable, Optional } from "@nestjs/common";
import { prisma } from "../../db/prisma";
import { TasteMemoryService } from "../recommendations/taste_memory.service";
import { DiscoveryJournalService } from "../discovery_journal/discovery_journal.service";

/** How many genres and moods the summary names. */
export const TASTE_SUMMARY_TOP = 3;

/**
 * The taste summary an assistant may read (#2810, ADR-TE-5): a short digest,
 * not a history. Only labels and one count: never a track, artist, playlist,
 * timestamp, typed note or anyone else's data.
 */
export type AssistantTasteSummary = {
  schemaVersion: "assistant-taste-summary/v1";
  /** One plain sentence for the assistant to read back. */
  summary: string;
  genres: string[];
  moods: string[];
  energy: "low" | "medium" | "high" | null;
  /** Tracks the listener discovered and came back to in the last 7 days. */
  recentDiscoveries: number;
  /** "off" when the listener stopped taste memory: everything else is empty. */
  tasteMemory: "on" | "off";
};

const ENERGY_BANDS = new Set(["low", "medium", "high"]);
/** A label is a short word or phrase, never an id, a URL or a sentence. */
const LABEL_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} &'+./-]{0,39}$/u;

/** Keeps short human labels only; drops anything shaped like an id or a sentence. */
export function safeTasteLabels(values: unknown, limit = TASTE_SUMMARY_TOP): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const label = value.trim().toLowerCase().replace(/_/g, " ");
    if (!LABEL_PATTERN.test(label)) continue;
    if (/\d{4,}|[0-9a-f]{8}-[0-9a-f]{4}|https?:/.test(label)) continue;
    if (!out.includes(label)) out.push(label);
    if (out.length >= limit) break;
  }
  return out;
}

export function describeTasteSummary(input: Omit<AssistantTasteSummary, "summary" | "schemaVersion">): string {
  if (input.tasteMemory === "off") {
    return "This listener has turned taste memory off, so there is no taste summary to share.";
  }
  const parts: string[] = [];
  if (input.genres.length) parts.push(`mostly listens to ${joinList(input.genres)}`);
  if (input.moods.length) parts.push(`likes ${joinList(input.moods)} moods`);
  if (input.energy) parts.push(`leans towards ${input.energy}-energy music`);
  const discoveries = input.recentDiscoveries > 0
    ? ` They came back to ${input.recentDiscoveries} new discover${input.recentDiscoveries === 1 ? "y" : "ies"} this week.`
    : "";
  if (!parts.length) return `Resonate has not learned this listener's taste yet.${discoveries}`;
  return `This listener ${joinList(parts)}.${discoveries}`;
}

function joinList(items: string[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Builds the taste summary, and records each assistant read. The listener's
 * Settings preview uses the same builder, so it shows exactly what an
 * assistant receives.
 */
@Injectable()
export class AssistantTasteService {
  constructor(
    @Optional() private readonly tasteMemory?: TasteMemoryService,
    @Optional() private readonly discoveryJournal?: DiscoveryJournalService,
  ) {}

  async summaryFor(userId: string): Promise<AssistantTasteSummary> {
    const settings = await prisma.listenerTasteMemorySettings.findUnique({
      where: { userId },
      select: { agentPlaybackTrainingEnabled: true },
    });
    if (settings && !settings.agentPlaybackTrainingEnabled) {
      return this.shape({ genres: [], moods: [], energy: null, recentDiscoveries: 0, tasteMemory: "off" });
    }

    const [memory, journal] = await Promise.all([
      this.tasteMemory?.getTasteMemory(userId).catch(() => null) ?? Promise.resolve(null),
      this.discoveryJournal?.getJournal(userId).catch(() => null) ?? Promise.resolve(null),
    ]);
    const summary = memory?.summary;
    const energy = (summary?.favoredEnergyBands ?? []).find((band: unknown) => typeof band === "string" && ENERGY_BANDS.has(band));
    const discoveries = journal?.headline?.resonantDiscoveriesThisWeek;
    return this.shape({
      genres: safeTasteLabels(summary?.favoredGenres),
      moods: safeTasteLabels(summary?.favoredMoods),
      energy: (energy as AssistantTasteSummary["energy"]) ?? null,
      recentDiscoveries: Number.isSafeInteger(discoveries) && discoveries! > 0 ? Math.min(discoveries!, 999) : 0,
      tasteMemory: "on",
    });
  }

  /** Marks the connection's last read and audits it; never stores the summary. */
  async recordRead(connectionId: string) {
    const connection = await prisma.assistantConnection.update({
      where: { id: connectionId },
      data: { tasteLastReadAt: new Date() },
      select: { id: true, userId: true, clientId: true },
    });
    await prisma.assistantAuditEvent.create({
      data: {
        userId: connection.userId,
        clientId: connection.clientId,
        connectionId: connection.id,
        action: "taste_read",
        scopes: ["taste:read"],
      },
    });
  }

  private shape(input: Omit<AssistantTasteSummary, "summary" | "schemaVersion">): AssistantTasteSummary {
    return { schemaVersion: "assistant-taste-summary/v1", summary: describeTasteSummary(input), ...input };
  }
}

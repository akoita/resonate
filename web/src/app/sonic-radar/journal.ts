import { formatDate } from "../../i18n/format";
import type { DiscoveryJournal, DiscoveryJournalGroup, DiscoveryJournalItem } from "../../lib/api";
import type { LocalTrack } from "../../lib/localLibrary";
import { catalogItemToLocalTrack } from "../../lib/sonicRadarSummary";

const DAY_MS = 86_400_000;

/** The translator for the `Journal` messages, from `useTranslations("Journal")`. */
export type JournalTranslator = (
    key: "groupLabel" | "groupLabelSession" | "sessionOnly" | "followUp" | "trackCount",
    values?: Record<string, string | number>,
) => string;

/**
 * Group heading for a journal group. The API groups by the UTC calendar day of
 * the qualifying listen, so the label is computed in UTC as well.
 */
export function formatGroupLabel(
    group: Pick<DiscoveryJournalGroup, "date" | "sessionId">,
    t: JournalTranslator,
    now: Date = new Date(),
    locale?: string,
): string {
    const day = Date.parse(`${group.date}T00:00:00.000Z`);
    if (!Number.isFinite(day)) return group.sessionId ? t("sessionOnly") : t("groupLabel", { when: "earlier" });
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const diff = Math.round((today - day) / DAY_MS);

    let values: Record<string, string | number>;
    if (diff <= 0) values = { when: "today" };
    else if (diff === 1) values = { when: "yesterday" };
    else if (diff < 7) values = { when: "days", days: diff };
    else {
        values = {
            when: "date",
            date: formatDate(day, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }, locale),
        };
    }
    return t(group.sessionId ? "groupLabelSession" : "groupLabel", values);
}

export function followUpLabel(followUp: DiscoveryJournalItem["followUp"], t: JournalTranslator): string {
    return t("followUp", { followUp: followUp === "saved" ? "saved" : "replayed" });
}

export function trackCountLabel(count: number, t: JournalTranslator): string {
    return t("trackCount", { count });
}

export function hasJournalItems(journal: DiscoveryJournal | null): boolean {
    return Boolean(journal?.groups.some((group) => group.items.length > 0));
}

/** A catalog track in the shape the playlist picker expects. */
export function journalItemToLocalTrack(item: DiscoveryJournalItem): LocalTrack {
    return catalogItemToLocalTrack(item);
}

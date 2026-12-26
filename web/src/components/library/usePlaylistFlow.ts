"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { LocalTrack } from "../../shared/player/track";
import { FLOW_MAX_TRACKS, loadFlowFacts, loadFlowOrder } from "../../lib/flow/flowFacts";
import type { FlowFacts } from "../../lib/flow/flowPlan";
import { catalogTrackIdOf } from "../../lib/trackIdentity";

type Entry = { id: string; track: LocalTrack | null };

export type FlowOrderResult =
    | { status: "ordered"; trackIds: string[] }
    | { status: "unchanged" }
    | { status: "too_long" }
    | { status: "failed" };

/** The id the server knows a playlist entry by: its catalog track, else the entry itself. */
function flowKey(entry: Entry): string {
    return (entry.track && catalogTrackIdOf(entry.track)) || entry.id;
}

/**
 * The order of `entries` that flows, as playlist entry ids. Entries that
 * share a catalog track stay together, in their own order.
 */
export async function orderEntriesForFlow(entries: readonly Entry[]): Promise<FlowOrderResult> {
    const byKey = new Map<string, string[]>();
    for (const entry of entries) {
        const key = flowKey(entry);
        byKey.set(key, [...(byKey.get(key) ?? []), entry.id]);
    }
    if (byKey.size > FLOW_MAX_TRACKS) return { status: "too_long" };
    if (byKey.size < 2) return { status: "unchanged" };
    const order = await loadFlowOrder([...byKey.keys()]);
    if (!order) return { status: "failed" };
    const trackIds = order.flatMap((key) => byKey.get(key) ?? []);
    if (trackIds.length !== entries.length) return { status: "failed" };
    return trackIds.every((id, index) => id === entries[index].id)
        ? { status: "unchanged" }
        : { status: "ordered", trackIds };
}

/** Measured tempo, key and energy for a playlist's rows, by playlist entry id. */
export function usePlaylistFlow(entries: readonly Entry[]) {
    const [factsByKey, setFactsByKey] = useState<Map<string, FlowFacts>>(new Map());
    const catalogKeys = useMemo(
        () => entries.flatMap((entry) => (entry.track && catalogTrackIdOf(entry.track)) || []),
        [entries],
    );
    const signature = catalogKeys.join("\u0000");

    useEffect(() => {
        if (catalogKeys.length === 0) return;
        const controller = new AbortController();
        void loadFlowFacts(catalogKeys, controller.signal).then((facts) => {
            if (!controller.signal.aborted) setFactsByKey(facts);
        });
        return () => controller.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature]);

    const factsFor = useCallback(
        (entry: Entry): FlowFacts | null => {
            const key = entry.track ? catalogTrackIdOf(entry.track) : null;
            return key ? factsByKey.get(key) ?? null : null;
        },
        [factsByKey],
    );
    /** True when at least one row has something measured: only then are the cells worth their room. */
    const hasFacts = useMemo(
        () => [...factsByKey.values()].some((facts) => facts.tempoBpm !== null || facts.camelot !== null || facts.energy !== null),
        [factsByKey],
    );
    return { factsFor, hasFacts };
}

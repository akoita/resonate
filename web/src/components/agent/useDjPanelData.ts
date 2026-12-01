import { useEffect, useMemo, useRef, useState } from "react";
import {
    getAgentMixVocabulary,
    getAgentRightNow,
    getAgentSounds,
    getTasteMemory,
    type AgentMixVocabulary,
    type AgentRightNow,
    type AgentSounds,
    type ListeningLane,
} from "../../lib/api";
import { getMyMixLocalContext, type MyMixLanesStatus } from "../../lib/agentMyMix";
import { pagePart, pageSoundsAllowExplicit } from "../../lib/agentPage";
import { SESSION_PRESETS, soundPresetsForFamilies } from "./sessionPresetData";

type Parts = {
    token: string;
    lanes?: ListeningLane[];
    // Why there are no lanes, or that the call failed: the two read differently (#2270).
    lanesStatus?: MyMixLanesStatus;
    vocabulary?: AgentMixVocabulary;
    // "Right now" (#2245): null when the request failed, which hides the starter.
    rightNow?: AgentRightNow | null;
    // The catalog's Sounds (#2249): null when the request failed, which keeps the static starters.
    sounds?: AgentSounds | null;
};

const NO_LANES: ListeningLane[] = [];
const READY: MyMixLanesStatus = { state: "ready" };
const EMPTY_VOCABULARY: AgentMixVocabulary = { genres: [], moods: [] };

/**
 * The catalog data the AI DJ setup reads (#2752): My Mix lanes and vocabulary, "Right now", and
 * the Sounds starters. Each part's first load joins the page's one request; later loads (a new
 * sign-in, a changed explicit choice) use the part's own route.
 */
export function useDjPanelData(token: string | null | undefined, soundsExplicit: boolean | undefined) {
    const pageLoadsRef = useRef(new Set<string>());
    const firstLoad = (key: string) => {
        if (pageLoadsRef.current.has(key)) return false;
        pageLoadsRef.current.add(key);
        return true;
    };
    // What was read, and for which sign-in: a part read for an earlier token is never shown.
    const [parts, setParts] = useState<Parts | null>(null);
    const update = (forToken: string, patch: Omit<Parts, "token">) =>
        setParts((previous) => (previous?.token === forToken ? { ...previous, ...patch } : { token: forToken, ...patch }));

    // My Mix uses the listener's current visible lanes and backend catalog vocabulary.
    useEffect(() => {
        if (!token) return;
        let current = true;
        // Independent calls: a failed vocabulary must not read as "no lanes", nor a failed
        // taste memory as a listener who has none (#2270).
        const viaPage = firstLoad("tasteMemory");
        void (viaPage ? pagePart(token, "tasteMemory", () => getTasteMemory(token)) : getTasteMemory(token))
            .then((memory) => {
                if (!memory) throw new Error("taste memory unavailable");
                if (!current) return;
                const lanes = memory.summary.listeningLanes ?? [];
                update(token, {
                    lanes,
                    lanesStatus:
                        lanes.length === 0
                            ? { state: "none", reason: memory.summary.listeningLanesEmptyReason ?? null }
                            : { state: "ready" },
                });
            })
            .catch(() => {
                if (!current) return;
                update(token, { lanes: [], lanesStatus: { state: "unavailable" } });
            });
        void (firstLoad("mixVocabulary")
            ? pagePart(token, "mixVocabulary", () => getAgentMixVocabulary(token))
            : getAgentMixVocabulary(token))
            .then((vocabulary) => {
                if (current) update(token, { vocabulary });
            })
            .catch(() => {
                if (current) update(token, { vocabulary: EMPTY_VOCABULARY });
            });
        return () => { current = false; };
    }, [token]);

    // "Right now" reads the listener's own habits for the current coarse bucket; only the bucket is sent.
    useEffect(() => {
        if (!token) return;
        let current = true;
        const context = getMyMixLocalContext();
        void (firstLoad("rightNow")
            ? pagePart(token, "rightNow", () => getAgentRightNow(token, context))
            : getAgentRightNow(token, context))
            .then((next) => {
                if (current) update(token, { rightNow: next });
            })
            .catch(() => {
                if (current) update(token, { rightNow: null });
            });
        return () => { current = false; };
    }, [token]);

    // The Sounds row follows the catalog: one cached request per explicit choice, never per render.
    // The explicit choice the shown counts were read with: the saved choice arriving with the
    // config does not ask again for the counts the page already read with it (#2752).
    const soundsReadForRef = useRef<boolean | undefined | null>(null);
    useEffect(() => {
        if (!token) {
            soundsReadForRef.current = null;
            return;
        }
        if (soundsExplicit !== undefined && soundsReadForRef.current === soundsExplicit) return;
        let current = true;
        const viaPage = firstLoad("sounds");
        const load = viaPage
            ? pagePart(token, "sounds", () => getAgentSounds(token, soundsExplicit)).then((next) => ({
                  next,
                  // The page read the saved choice; a direct read used the one asked for.
                  readWith: pageSoundsAllowExplicit(token) ?? soundsExplicit,
              }))
            : getAgentSounds(token, soundsExplicit).then((next) => ({ next, readWith: soundsExplicit }));
        void load
            .then(({ next, readWith }) => {
                if (!current) return;
                update(token, { sounds: next });
                soundsReadForRef.current = readWith;
            })
            .catch(() => {
                if (current) update(token, { sounds: null });
            });
        return () => { current = false; };
    }, [token, soundsExplicit]);

    const mine = token && parts?.token === token ? parts : null;
    const sounds = mine?.sounds ?? null;
    const { starterPresets, soundCounts } = useMemo(() => {
        if (!sounds) return { starterPresets: SESSION_PRESETS, soundCounts: undefined };
        const available = soundPresetsForFamilies(sounds.families, sounds.minTracks);
        return {
            starterPresets: [
                ...SESSION_PRESETS.filter((preset) => preset.group === "mood"),
                ...available.presets,
            ],
            soundCounts: available.counts,
        };
    }, [sounds]);

    return {
        myMixLanes: mine?.lanes ?? NO_LANES,
        myMixLanesStatus: mine?.lanesStatus ?? READY,
        myMixVocabulary: mine?.vocabulary ?? EMPTY_VOCABULARY,
        rightNow: mine?.rightNow ?? null,
        sounds,
        starterPresets,
        soundCounts,
    };
}

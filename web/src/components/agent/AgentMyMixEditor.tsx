"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type {
    AgentMixCoverage,
    AgentMixVocabulary,
    AgentMyMixAddition,
    AgentMyMixPreferences,
    ListeningLane,
} from "../../lib/api";
import {
    MAX_MY_MIX_ADDITIONS,
    addMyMixAddition,
    myMixAdditionOptions,
    myMixContextLabel,
    myMixCoverageNotes,
    removeMyMixAddition,
    selectedMyMixLanes,
    setMyMixLaneBoost,
    setMyMixLaneIncluded,
} from "../../lib/agentMyMix";
import type { Translator } from "../../i18n/translator";

type Props = {
    lanes: readonly ListeningLane[];
    vocabulary: AgentMixVocabulary;
    preferences: AgentMyMixPreferences;
    coverage?: AgentMixCoverage | null;
    isSaving?: boolean;
    saveMessage?: string | null;
    canSave?: boolean;
    onChange: (next: AgentMyMixPreferences) => void;
    onSave: () => void;
};

function additionLabel(addition: AgentMyMixAddition, t: Translator<"Dj">): string {
    return addition.genre ? t("mix.genre", { name: addition.genre }) : t("mix.mood", { name: addition.mood ?? "" });
}

export default function AgentMyMixEditor({
    lanes,
    vocabulary,
    preferences,
    coverage,
    isSaving = false,
    saveMessage,
    canSave = false,
    onChange,
    onSave,
}: Props) {
    const t = useTranslations("Dj");
    const [additionSelection, setAdditionSelection] = useState("");
    const visibleLanes = lanes.filter((lane) => !lane.hidden);
    const selected = selectedMyMixLanes(preferences, visibleLanes);
    const selectedIds = new Set(selected.map((lane) => lane.id));
    const boostedIds = new Set(selected.filter((lane) => lane.boost).map((lane) => lane.id));
    const options = myMixAdditionOptions(vocabulary);
    const notes = myMixCoverageNotes(coverage, t);
    const contextLabel = myMixContextLabel(preferences.context, t);

    const addSelectedFilter = () => {
        const separator = additionSelection.indexOf(":");
        if (separator < 0) return;
        const kind = additionSelection.slice(0, separator);
        const value = additionSelection.slice(separator + 1);
        const addition = kind === "genre" ? { genre: value } : { mood: value };
        const next = addMyMixAddition(preferences, vocabulary, addition);
        if (next !== preferences) {
            onChange(next);
            setAdditionSelection("");
        }
    };

    return (
        <section className="aid-my-mix" aria-label={t("mix.section")}>
            <div className="aid-my-mix-intro">
                <p>{t("mix.intro")}</p>
                {contextLabel ? <p className="aid-my-mix-context">{t("mix.tuned", { context: contextLabel })}</p> : null}
            </div>

            <ul className="aid-my-mix-lanes" aria-label={t("mix.lanes")}>
                {visibleLanes.map((lane) => {
                    const included = selectedIds.has(lane.id);
                    const boosted = boostedIds.has(lane.id);
                    return (
                        <li className="aid-my-mix-lane" key={lane.id}>
                            <label className="aid-my-mix-lane-name">
                                <input
                                    type="checkbox"
                                    checked={included}
                                    aria-label={t("mix.include", { lane: lane.label })}
                                    onChange={(event) =>
                                        onChange(setMyMixLaneIncluded(preferences, visibleLanes, lane.id, event.target.checked))
                                    }
                                />
                                <span>{lane.label}</span>
                            </label>
                            <button
                                className={`aid-my-mix-boost ${boosted ? "active" : ""}`}
                                type="button"
                                aria-pressed={boosted}
                                aria-label={t(boosted ? "mix.unboostLane" : "mix.boostLane", { lane: lane.label })}
                                disabled={!included}
                                onClick={() => onChange(setMyMixLaneBoost(preferences, visibleLanes, lane.id, !boosted))}
                            >
                                {t(boosted ? "mix.boosted" : "mix.boost")}
                            </button>
                        </li>
                    );
                })}
            </ul>

            <div className="aid-my-mix-additions">
                <label htmlFor="aid-my-mix-addition">{t("mix.addLabel")}</label>
                <div className="aid-my-mix-add-row">
                    <select
                        id="aid-my-mix-addition"
                        aria-label={t("mix.addSelect")}
                        value={additionSelection}
                        onChange={(event) => setAdditionSelection(event.target.value)}
                    >
                        <option value="">{t("mix.choose")}</option>
                        {options.genres.map((genre) => (
                            <option key={`genre:${genre}`} value={`genre:${genre}`}>{t("mix.genre", { name: genre })}</option>
                        ))}
                        {options.moods.map((mood) => (
                            <option key={`mood:${mood}`} value={`mood:${mood}`}>{t("mix.mood", { name: mood })}</option>
                        ))}
                    </select>
                    <button
                        type="button"
                        className="aid-my-mix-add-button"
                        disabled={!additionSelection || (preferences.additions?.length ?? 0) >= MAX_MY_MIX_ADDITIONS}
                        onClick={addSelectedFilter}
                    >
                        {t("mix.add")}
                    </button>
                </div>
                <p className="aid-my-mix-hint">{t("mix.limit", { max: MAX_MY_MIX_ADDITIONS })}</p>
                {(preferences.additions?.length ?? 0) > 0 ? (
                    <ul className="aid-my-mix-added" aria-label={t("mix.added")}>
                        {preferences.additions?.map((addition) => (
                            <li key={addition.genre ? `genre:${addition.genre}` : `mood:${addition.mood}`}>
                                <span>{additionLabel(addition, t)}</span>
                                <button
                                    type="button"
                                    aria-label={t("mix.removeNamed", { label: additionLabel(addition, t) })}
                                    onClick={() => onChange(removeMyMixAddition(preferences, addition))}
                                >
                                    {t("mix.remove")}
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>

            {notes.length > 0 ? (
                <div className="aid-my-mix-coverage" role="status" aria-label={t("upNext.mixAvailability")}>
                    {notes.map((note) => <p key={note}>{note}</p>)}
                </div>
            ) : null}

            <div className="aid-my-mix-save">
                <p>{t("mix.saveHint")}</p>
                <button type="button" disabled={!canSave || isSaving} onClick={onSave}>
                    {t(isSaving ? "mix.saving" : "mix.save")}
                </button>
                {saveMessage ? <p role="status">{saveMessage}</p> : null}
            </div>
        </section>
    );
}

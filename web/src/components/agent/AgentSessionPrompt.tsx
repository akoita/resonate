"use client";

import Link from "next/link";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type {
    AgentDiscoveryLevel,
    AgentMixCoverage,
    AgentMixVocabulary,
    AgentMyMixPreferences,
    AgentRequestCoverage,
    AgentRightNow,
    AgentSessionEnergy,
    AgentSessionRequest,
    AgentSessionRequestIgnoredKey,
    ListeningLane,
} from "../../lib/api";
import {
    SESSION_REQUEST_MAX_TEXT_LENGTH,
    artistChips,
    chipsFromRequest,
    newArtistsChips,
    seedChips,
    coverageLine,
    ignoredKeyLabels,
    readTempoDraft,
    SESSION_TEMPO_MAX_BPM,
    SESSION_TEMPO_MIN_BPM,
} from "../../lib/agentSessionRequest";
import { SESSION_PRESETS, SESSION_PROMPT_EXAMPLE_KEYS, soundCountLabel, type SessionPreset } from "./sessionPresetData";
import AgentMyMixEditor from "./AgentMyMixEditor";
import {
    myMixNoLanesMessage,
    selectedMyMixLanes,
    type MyMixLanesStatus,
} from "../../lib/agentMyMix";
import { rightNowPhrase, rightNowReason } from "../../lib/agentRightNow";
import { DJ_PICK_RULES_HREF, openDjPickRules } from "../../lib/djPickRules";
import { presetText } from "../../lib/djPresetLabels";
import type { MessageKey, Translator } from "../../i18n/translator";

/** Where the DJ's saved vibes are edited. */
export const DJ_SETTINGS_HREF = "/settings?section=dj";
const STARTING_TASTE_VISIBLE_VIBES = 3;

/** "Chill, Deep House…" for a few saved vibes; the ellipsis marks that there are more. */
export function startingTasteSummary(vibes: readonly string[]): string {
    const shown = vibes.slice(0, STARTING_TASTE_VISIBLE_VIBES).join(", ");
    return vibes.length > STARTING_TASTE_VISIBLE_VIBES ? `${shown}…` : shown;
}

const MORE_LIKE_TITLE_MAX = 28;

/** A long track title shortened for a button; the full title stays in the tooltip and the seed chip. */
function truncateTitle(title: string): string {
    const clean = title.trim();
    return clean.length > MORE_LIKE_TITLE_MAX ? `${clean.slice(0, MORE_LIKE_TITLE_MAX - 1).trimEnd()}…` : clean;
}

const PLACEHOLDER_ROTATE_MS = 5000;

/**
 * The starter rows (#2249): Moments set a feel (mood, energy, tempo) across all
 * genres; Sounds set everyday genre families. A "For you" row sits above them
 * and shows only what works today: "Right now" (#2245, with its reason) and My Mix.
 */
const PRESET_ROWS: Array<{ key: SessionPreset["group"]; labelKey: MessageKey<"Dj"> }> = [
    { key: "mood", labelKey: "prompt.moments" },
    { key: "genre", labelKey: "prompt.sounds" },
];

const ENERGY_OPTIONS: AgentSessionEnergy[] = ["low", "medium", "high"];

/**
 * The Discovery control's three steps (#2327), with what each one does in plain words. Mixed is
 * today's behaviour and the default; the hint under the control follows the chosen step.
 */
const DISCOVERY_STEPS: Array<{
    level: AgentDiscoveryLevel;
    labelKey: MessageKey<"Dj">;
    hintKey: MessageKey<"Dj">;
}> = [
    {
        level: "familiar",
        labelKey: "prompt.familiar",
        hintKey: "prompt.familiarHint",
    },
    {
        level: "mixed",
        labelKey: "prompt.mixed",
        hintKey: "prompt.mixedHint",
    },
    {
        level: "new",
        labelKey: "prompt.new",
        hintKey: "prompt.newHint",
    },
];

/** A starter's words in the listener's language; its own English when no message names it. */
function presetWords(preset: SessionPreset, t: Translator<"Dj">) {
    return {
        name: presetText(preset.intent, "name", t) ?? preset.name,
        description: presetText(preset.intent, "description", t) ?? preset.description,
        hear: t("prompt.hear", { output: presetText(preset.intent, "output", t) ?? preset.output }),
    };
}

type Props = {
    text: string;
    onTextChange: (value: string) => void;
    presets?: SessionPreset[];
    /**
     * Playable tracks per Sounds starter intent, from the catalog. A starter with
     * a count shows it lightly ("World Music · 40+"); one without shows none (#2249).
     */
    soundCounts?: Readonly<Record<string, number>>;
    /** Intent of the preset that stands for the current filters, if untouched. */
    activePresetIntent?: string | null;
    onSelectPreset: (preset: SessionPreset) => void;
    request: AgentSessionRequest | null;
    /** Catalog artists the sentence named (#2241), shown as removable "Like: <Artist>" chips. */
    artists?: readonly string[];
    /** What the session starts from (#2244), shown as a removable "From: <label>" chip. */
    seed?: { label: string } | null;
    onRemoveChip: (chipKey: string) => void;
    /** Sets the Energy filter; null clears it back to "the DJ decides". */
    onEnergyChange: (band: AgentSessionEnergy | null) => void;
    /**
     * Sets the Tempo filter (a BPM range, #2327); null clears it. The control is offered only
     * when this is given, so it is never a dead one.
     */
    onTempoChange?: (bpm: NonNullable<AgentSessionRequest["bpm"]> | null) => void;
    /**
     * The Discovery control (#2327): Familiar, Mixed or New. Mixed is the default and today's
     * behaviour. Absent while it does not apply (My Mix), which hides it.
     */
    discovery?: {
        value: AgentDiscoveryLevel;
        onChange: (next: AgentDiscoveryLevel) => void;
    };
    /**
     * The one-time hint after the first finished session (#2327): an example sentence the
     * listener can try, and a way to dismiss it for good. Absent when it should not show.
     */
    tip?: {
        example: string;
        onTry: () => void;
        onDismiss: () => void;
    };
    /** Phrases the DJ could not turn into a filter. */
    unparsed?: string[];
    /** Filters the sentence set that a listening session does not use. */
    ignored?: AgentSessionRequestIgnoredKey[];
    coverage?: AgentRequestCoverage | null;
    /** The sentence is being read (debounce or request in flight). */
    isParsing?: boolean;
    parseError?: string | null;
    /**
     * The DJ's saved vibes: where a session starts when it has no filters.
     * Undefined while the DJ is not loaded, which hides the line.
     */
    savedVibes?: readonly string[];
    /** A session is live: the main action updates it instead of starting one. */
    isLive?: boolean;
    isBusy?: boolean;
    /** The saved "include explicit tracks" choice; applies from the next pick. */
    explicit?: {
        enabled: boolean;
        isSaving?: boolean;
        error?: string | null;
        onChange: (next: boolean) => void;
    };
    /**
     * "Fill with similar sounds" (#2316). Off by default: the DJ plays only what matches
     * the request and says so when the catalog has fewer matches than the set needs. On,
     * it adds similar tracks and marks them. Offered only while the request names a
     * genre, an artist or a seed, because it changes nothing otherwise.
     */
    fillSimilar?: {
        enabled: boolean;
        onChange: (next: boolean) => void;
    };
    /**
     * "Right now" (#2245): the first For you starter. It sets no filters; the session goes by the
     * listener's habits for this time of day, and the reason is always visible. Absent while the
     * summary has not loaded, which hides the starter.
     */
    rightNow?: {
        summary: AgentRightNow;
        selected: boolean;
        onSelect: () => void;
    };
    /**
     * "More like <the track that last resonated>" (#2249): a session seeded from it. Absent when
     * the listener has no resonant track, which hides the starter.
     */
    moreLike?: {
        title: string;
        selected: boolean;
        onSelect: () => void;
    };
    /**
     * "New artists in <your top family>" (#2249): that family's starter, limited to artists the
     * listener has never played. Absent without a top family the catalog can fill.
     */
    newArtists?: {
        familyName: string;
        selected: boolean;
        onSelect: () => void;
    };
    /** The session is limited to artists the listener has never played; shown as a removable chip. */
    newArtistsOnly?: boolean;
    myMix?: {
        lanes: readonly ListeningLane[];
        /** Whether the lanes loaded, are empty (and why), or could not be loaded (#2270). */
        lanesStatus?: MyMixLanesStatus;
        vocabulary: AgentMixVocabulary;
        preferences: AgentMyMixPreferences | null;
        coverage?: AgentMixCoverage | null;
        isSaving?: boolean;
        saveMessage?: string | null;
        canSave?: boolean;
        onSelect: () => void;
        onChange: (next: AgentMyMixPreferences) => void;
        onSave: () => void;
    };
    onSubmit: () => void;
};

/**
 * "What's this session for?": a sentence box, preset quick starts, and the
 * parsed filters as editable chips. Presentational; the panel owns the state.
 */
export default function AgentSessionPrompt({
    text,
    onTextChange,
    presets = SESSION_PRESETS,
    soundCounts,
    activePresetIntent = null,
    onSelectPreset,
    request,
    artists = [],
    seed = null,
    onRemoveChip,
    onEnergyChange,
    onTempoChange,
    discovery,
    tip,
    unparsed = [],
    ignored = [],
    coverage = null,
    isParsing = false,
    parseError = null,
    savedVibes,
    isLive = false,
    isBusy = false,
    explicit,
    fillSimilar,
    rightNow,
    moreLike,
    newArtists,
    newArtistsOnly = false,
    myMix,
    onSubmit,
}: Props) {
    const t = useTranslations("Dj");
    const id = useId();
    const textId = `${id}-text`;
    const explicitId = `${id}-explicit`;
    const fillSimilarId = `${id}-fill-similar`;
    const energyId = `${id}-energy`;
    const discoveryId = `${id}-discovery`;
    // The selected starter's description is always visible: nothing relies on hover (touch).
    const describedPreset = presets.find((preset) => preset.intent === activePresetIntent) ?? null;
    // One starter row at a time (#2748): the listener's choice, else the row of the chosen starter,
    // else Moments.
    const [chosenRow, setChosenRow] = useState<SessionPreset["group"] | null>(null);
    // A newly chosen starter (from any row, For you included) shows its own row again.
    const [rowChosenFor, setRowChosenFor] = useState(activePresetIntent);
    if (rowChosenFor !== activePresetIntent) {
        setRowChosenFor(activePresetIntent);
        setChosenRow(null);
    }
    const availableRows = PRESET_ROWS.filter((row) => presets.some((preset) => preset.group === row.key));
    const activeRow = describedPreset?.group ?? null;
    const shownRow =
        (chosenRow && availableRows.some((row) => row.key === chosenRow) ? chosenRow : null) ??
        (activeRow && availableRows.some((row) => row.key === activeRow) ? activeRow : null) ??
        availableRows[0]?.key ??
        null;
    // What Fine-tune holds that differs from the defaults, shown on its folded summary.
    const fineTuneSummary = fineTuneSummaryOf({
        energy: myMix?.preferences ? null : (request?.energy ?? null),
        bpm: myMix?.preferences ? null : (request?.bpm ?? null),
        discovery: discovery?.value ?? null,
        explicit: explicit?.enabled === true,
        fillSimilar: fillSimilar?.enabled === true && !myMix?.preferences,
    }, t);
    // The placeholder cycles through real examples while the box is empty.
    const [exampleIndex, setExampleIndex] = useState(0);
    const boxIsEmpty = text.length === 0;
    useEffect(() => {
        if (!boxIsEmpty) return;
        const timer = setInterval(
            () => setExampleIndex((index) => (index + 1) % SESSION_PROMPT_EXAMPLE_KEYS.length),
            PLACEHOLDER_ROTATE_MS,
        );
        return () => clearInterval(timer);
    }, [boxIsEmpty]);
    const tasteTags = {
        strong: (chunks: ReactNode) => <strong>{chunks}</strong>,
        link: (chunks: ReactNode) => <Link href={DJ_SETTINGS_HREF}>{chunks}</Link>,
    };
    const presetDescriptionId = (preset: SessionPreset) =>
        `${id}-preset-${preset.intent.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const chips = [
        ...seedChips(seed, t),
        ...newArtistsChips(newArtistsOnly, t),
        ...artistChips(artists, t),
        ...chipsFromRequest(request, t),
    ];
    const ignoredLabels = ignoredKeyLabels(ignored, t);
    const coverageSummary = coverageLine(coverage, request, t);
    const myMixHasInputs = myMix?.preferences
        ? selectedMyMixLanes(myMix.preferences, myMix.lanes).length > 0 || (myMix.preferences.additions?.length ?? 0) > 0
        : false;
    const hasMyMixLanes = Boolean(myMix && myMix.lanes.some((lane) => !lane.hidden));
    // Why My Mix is not offered: an empty set of lanes says what to do next; a failed call says
    // only that it could not load. Lanes that are all hidden are the listener's own choice (#2270).
    const myMixNote =
        myMix && !hasMyMixLanes && myMix.lanes.length === 0
            ? myMix.lanesStatus?.state === "unavailable"
                ? { kind: "unavailable", text: t("mix.unavailable") }
                : myMix.lanesStatus?.state === "none"
                    ? { kind: "none", text: myMixNoLanesMessage(myMix.lanesStatus.reason, t) }
                    : null
            : null;
    const submitDisabled = isParsing || isBusy;
    const submitLabel = t(
        isBusy
            ? isLive ? "prompt.updating" : "prompt.starting"
            : isParsing
                ? "prompt.reading"
                : isLive ? "prompt.update" : "prompt.start",
    );
    const describedWords = describedPreset ? presetWords(describedPreset, t) : null;

    return (
        <section className="aid-prompt" aria-labelledby={`${id}-label`} data-testid="agent-session-prompt">
            <label id={`${id}-label`} htmlFor={textId} className="aid-prompt-label">
                {t("prompt.label")}
            </label>
            {/* #2747: Start sits next to the sentence; Enter starts, Shift+Enter adds a line. */}
            <div className="aid-prompt-entry">
                <textarea
                    id={textId}
                    className="aid-prompt-input"
                    value={text}
                    rows={2}
                    maxLength={SESSION_REQUEST_MAX_TEXT_LENGTH}
                    placeholder={t(SESSION_PROMPT_EXAMPLE_KEYS[exampleIndex])}
                    aria-describedby={`${id}-hint`}
                    onChange={(event) => onTextChange(event.target.value)}
                    onKeyDown={(event) => {
                        if (!isSubmitKey(event)) return;
                        event.preventDefault();
                        if (!submitDisabled) onSubmit();
                    }}
                />
                <button type="button" className="aid-prompt-submit" disabled={submitDisabled} onClick={onSubmit}>
                    {submitLabel}
                </button>
            </div>
            <p id={`${id}-hint`} className="aid-prompt-hint">
                {t("prompt.hint", { live: isLive ? "yes" : "no" })}
            </p>

            {tip ? (
                <p className="aid-prompt-tip" data-testid="agent-first-session-tip">
                    <span>
                        {t.rich("prompt.tip", {
                            example: tip.example,
                            try: (chunks) => (
                                <button type="button" className="aid-prompt-tip-try" onClick={tip.onTry}>
                                    {chunks}
                                </button>
                            ),
                        })}
                    </span>
                    <button
                        type="button"
                        className="aid-prompt-chip-remove"
                        aria-label={t("prompt.tipDismiss")}
                        onClick={tip.onDismiss}
                    >
                        <span aria-hidden="true">×</span>
                    </button>
                </p>
            ) : null}

            <div className="aid-prompt-preset-groups">
                {/* For you: only what works today (Right now, and My Mix once there are lanes to blend). */}
                {rightNow || moreLike || newArtists || hasMyMixLanes || myMixNote ? (
                    <div className="aid-prompt-preset-group aid-my-mix-choice">
                        <span id={`${id}-presets-for-you`} className="aid-prompt-preset-group-label">
                            {t("prompt.forYou")}
                        </span>
                        <div className="aid-prompt-presets" role="group" aria-labelledby={`${id}-presets-for-you`}>
                            {rightNow ? (
                                <button
                                    type="button"
                                    className={`aid-prompt-preset ${rightNow.selected ? "active" : ""}`}
                                    aria-pressed={rightNow.selected}
                                    aria-describedby={`${id}-right-now-reason`}
                                    onClick={rightNow.onSelect}
                                >
                                    {t("rightNow.name")}
                                </button>
                            ) : null}
                            {moreLike ? (
                                <button
                                    type="button"
                                    className={`aid-prompt-preset ${moreLike.selected ? "active" : ""}`}
                                    aria-pressed={moreLike.selected}
                                    title={t("prompt.moreLike", { title: moreLike.title })}
                                    aria-label={t("prompt.moreLike", { title: moreLike.title })}
                                    onClick={moreLike.onSelect}
                                >
                                    {t("prompt.moreLike", { title: truncateTitle(moreLike.title) })}
                                </button>
                            ) : null}
                            {newArtists ? (
                                <button
                                    type="button"
                                    className={`aid-prompt-preset ${newArtists.selected ? "active" : ""}`}
                                    aria-pressed={newArtists.selected}
                                    onClick={newArtists.onSelect}
                                >
                                    {t("prompt.newArtistsIn", { family: newArtists.familyName })}
                                </button>
                            ) : null}
                            {hasMyMixLanes && myMix ? (
                                <button
                                    type="button"
                                    className={`aid-prompt-preset ${myMix.preferences ? "active" : ""}`}
                                    aria-pressed={Boolean(myMix.preferences)}
                                    onClick={myMix.onSelect}
                                >
                                    {t("prompt.myMix")}
                                </button>
                            ) : null}
                        </div>
                        {/* The reason is always visible (touch has no hover) and says so on a cold start. */}
                        {rightNow ? (
                            <p
                                id={`${id}-right-now-reason`}
                                className="aid-prompt-hint"
                                data-testid="agent-right-now-reason"
                            >
                                {rightNowReason(rightNow.summary, savedVibes?.length !== 0, t)}
                            </p>
                        ) : null}
                        {myMixNote ? (
                            <p
                                className="aid-prompt-hint"
                                data-testid="agent-my-mix-unavailable-reason"
                                data-kind={myMixNote.kind}
                            >
                                {myMixNote.text}
                            </p>
                        ) : null}
                        {hasMyMixLanes && myMix?.preferences ? (
                            <AgentMyMixEditor
                                lanes={myMix.lanes}
                                vocabulary={myMix.vocabulary}
                                preferences={myMix.preferences}
                                coverage={myMix.coverage}
                                isSaving={myMix.isSaving}
                                saveMessage={myMix.saveMessage}
                                canSave={myMix.canSave}
                                onChange={myMix.onChange}
                                onSave={myMix.onSave}
                            />
                        ) : null}
                    </div>
                ) : null}

                {/* #2748: one row of starters at a time; the switch picks Moments or Sounds. */}
                {availableRows.length > 1 ? (
                    <div className="aid-prompt-row-switch" role="group" aria-label={t("prompt.starters")}>
                        {availableRows.map((row) => (
                            <button
                                key={row.key}
                                type="button"
                                className={`aid-prompt-row-tab ${shownRow === row.key ? "active" : ""}`}
                                aria-pressed={shownRow === row.key}
                                aria-controls={`${id}-presets-${row.key}-group`}
                                onClick={() => setChosenRow(row.key)}
                            >
                                {t(row.labelKey)}
                            </button>
                        ))}
                    </div>
                ) : null}
                {PRESET_ROWS.map((row) => {
                    const rowPresets = presets.filter((preset) => preset.group === row.key);
                    if (rowPresets.length === 0) return null;
                    const rowLabelId = `${id}-presets-${row.key}`;
                    return (
                        <div
                            key={row.key}
                            id={`${rowLabelId}-group`}
                            className="aid-prompt-preset-group"
                            hidden={shownRow !== row.key}
                        >
                            <span id={rowLabelId} className="aid-prompt-preset-group-label visually-hidden">
                                {t(row.labelKey)}
                            </span>
                            <div className="aid-prompt-presets" role="group" aria-labelledby={rowLabelId}>
                                {rowPresets.map((preset) => (
                                    <button
                                        key={preset.name}
                                        type="button"
                                        className={`aid-prompt-preset ${activePresetIntent === preset.intent ? "active" : ""}`}
                                        aria-pressed={activePresetIntent === preset.intent}
                                        aria-describedby={presetDescriptionId(preset)}
                                        onClick={() => onSelectPreset(preset)}
                                    >
                                        {presetWords(preset, t).name}
                                        {preset.group === "genre" && soundCounts?.[preset.intent] !== undefined ? (
                                            <span className="aid-prompt-preset-count" data-testid="agent-sound-count">
                                                {"· "}
                                                {soundCountLabel(soundCounts[preset.intent])}
                                                <span className="visually-hidden"> {t("prompt.tracks")}</span>
                                            </span>
                                        ) : null}
                                    </button>
                                ))}
                            </div>
                            {/* Descriptions live outside the buttons so they never join the button's name. */}
                            <div className="visually-hidden">
                                {rowPresets.map((preset) => (
                                    <span key={preset.name} id={presetDescriptionId(preset)}>
                                        {presetWords(preset, t).description} {presetWords(preset, t).hear}
                                    </span>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
            {describedWords ? (
                <p className="aid-prompt-preset-about" data-testid="agent-session-preset-about">
                    <strong>{describedWords.name}.</strong> {describedWords.description}{" "}
                    <span className="aid-prompt-preset-expect">{describedWords.hear}</span>
                </p>
            ) : rightNow?.selected ? (
                <p className="aid-prompt-hint" data-testid="agent-right-now-about">
                    {t("rightNow.about")}
                </p>
            ) : myMix?.preferences ? (
                <p className="aid-prompt-hint">
                    {t(myMixHasInputs ? "prompt.mixBlend" : "prompt.mixNone")}
                </p>
            ) : null}

            <div className="aid-prompt-filters" aria-live="polite">
                {chips.length > 0 ? (
                    <ul className="aid-prompt-chips" aria-label={t("prompt.filters")}>
                        {chips.map((chip) => (
                            <li key={chip.key} className={`aid-prompt-chip aid-prompt-chip--${chip.kind}`}>
                                <span>{chip.label}</span>
                                <button
                                    type="button"
                                    className="aid-prompt-chip-remove"
                                    aria-label={t("prompt.removeFilter", { label: chip.label })}
                                    onClick={() => onRemoveChip(chip.key)}
                                >
                                    <span aria-hidden="true">×</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : myMix?.preferences ? null : (
                    <p className="aid-prompt-hint" data-testid="agent-dj-starting-taste">
                        {isParsing ? (
                            t("prompt.readingText")
                        ) : savedVibes === undefined ? null : savedVibes.length > 0 ? (
                            rightNow?.summary.status === "ready"
                                ? t.rich("prompt.startsFromHabit", {
                                    when: rightNowPhrase(rightNow.summary.context, t),
                                    vibes: startingTasteSummary(savedVibes),
                                    ...tasteTags,
                                })
                                : t.rich("prompt.startsFrom", { vibes: startingTasteSummary(savedVibes), ...tasteTags })
                        ) : (
                            t.rich("prompt.noVibes", tasteTags)
                        )}
                    </p>
                )}
                {coverageSummary ? (
                    <p
                        className={`aid-prompt-note aid-prompt-note--coverage aid-prompt-note--coverage-${coverageSummary.kind}`}
                        data-testid="agent-session-coverage"
                    >
                        {coverageSummary.text}
                        {" \u00B7 "}
                        {/* The honest coverage line points at the rule behind it (#2775). */}
                        <a
                            href={DJ_PICK_RULES_HREF}
                            onClick={(event) => {
                                // A modified click (new tab or window) keeps the browser's own behaviour.
                                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                                if (openDjPickRules()) event.preventDefault();
                            }}
                        >
                            {t("rules.title")}
                        </a>
                    </p>
                ) : null}
                {parseError ? (
                    <p className="aid-prompt-note aid-prompt-note--error" role="status">
                        {parseError}
                    </p>
                ) : null}
                {unparsed.length > 0 ? (
                    <p className="aid-prompt-note">
                        {t("prompt.unread", {
                            phrases: unparsed.map((phrase) => t("prompt.quoted", { phrase })).join(", "),
                        })}
                    </p>
                ) : null}
                {ignoredLabels.length > 0 ? (
                    <p className="aid-prompt-note">{t("prompt.ignored", { labels: ignoredLabels.join(", ") })}</p>
                ) : null}
            </div>

            {/* Fine-tune (#2748, was the Adjust row): optional filters that combine with any starter or
                sentence, folded away until wanted. The summary names what is set, so nothing set is hidden. */}
            <details className="aid-finetune" data-testid="agent-session-adjust">
                <summary className="aid-finetune-summary">
                    <span id={`${id}-adjust`} className="aid-finetune-title">{t("prompt.fineTune")}</span>
                    <span className="aid-finetune-set" data-testid="agent-finetune-summary">
                        {fineTuneSummary.length > 0 ? fineTuneSummary.join(" · ") : t("prompt.fineTuneEmpty")}
                    </span>
                </summary>
                <div className="aid-prompt-adjust-row" role="group" aria-labelledby={`${id}-adjust`}>
                    {myMix?.preferences ? null : (
                        <div className="aid-prompt-adjust-energy">
                            <label className="aid-prompt-chip-label" htmlFor={energyId}>
                                {t("prompt.energy")}
                            </label>
                            <select
                                id={energyId}
                                className="aid-prompt-chip-select"
                                value={request?.energy ?? ""}
                                onChange={(event) =>
                                    onEnergyChange(event.target.value === "" ? null : (event.target.value as AgentSessionEnergy))
                                }
                            >
                                <option value="">{t("prompt.energyAny")}</option>
                                {ENERGY_OPTIONS.map((band) => (
                                    <option key={band} value={band}>
                                        {t("prompt.energyBand", { energy: band })}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                    {onTempoChange && !myMix?.preferences ? (
                        <TempoFilter bpm={request?.bpm ?? null} onChange={onTempoChange} />
                    ) : null}
                    {explicit ? (
                        <div className="aid-prompt-explicit">
                            <label className="aid-prompt-explicit-label" htmlFor={explicitId}>
                                <input
                                    id={explicitId}
                                    type="checkbox"
                                    checked={explicit.enabled}
                                    disabled={explicit.isSaving}
                                    aria-describedby={`${explicitId}-hint`}
                                    onChange={(event) => explicit.onChange(event.target.checked)}
                                />
                                <span>{t("prompt.explicit")}</span>
                            </label>
                            <p id={`${explicitId}-hint`} className="aid-prompt-hint">
                                {t("prompt.explicitHint")}
                            </p>
                            {explicit.error ? (
                                <p className="aid-prompt-note aid-prompt-note--error" role="status">
                                    {explicit.error}
                                </p>
                            ) : null}
                        </div>
                    ) : null}
                    {fillSimilar && !myMix?.preferences ? (
                        <div className="aid-prompt-explicit" data-testid="agent-session-fill-similar">
                            <label className="aid-prompt-explicit-label" htmlFor={fillSimilarId}>
                                <input
                                    id={fillSimilarId}
                                    type="checkbox"
                                    role="switch"
                                    checked={fillSimilar.enabled}
                                    aria-describedby={`${fillSimilarId}-hint`}
                                    onChange={(event) => fillSimilar.onChange(event.target.checked)}
                                />
                                <span>{t("prompt.fill")}</span>
                            </label>
                            <p id={`${fillSimilarId}-hint`} className="aid-prompt-hint">
                                {t(fillSimilar.enabled ? "prompt.fillOn" : "prompt.fillOff")}
                            </p>
                        </div>
                    ) : null}
                </div>
                {discovery ? (
                    <div className="aid-prompt-discovery" data-testid="agent-session-discovery">
                        <span id={discoveryId} className="aid-prompt-chip-label">
                            {t("prompt.discovery")}
                        </span>
                        <div className="aid-prompt-presets" role="group" aria-labelledby={discoveryId}>
                            {DISCOVERY_STEPS.map((step) => (
                                <button
                                    key={step.level}
                                    type="button"
                                    className={`aid-prompt-preset ${discovery.value === step.level ? "active" : ""}`}
                                    aria-pressed={discovery.value === step.level}
                                    aria-describedby={`${discoveryId}-hint`}
                                    onClick={() => discovery.onChange(step.level)}
                                >
                                    {t(step.labelKey)}
                                </button>
                            ))}
                        </div>
                        <p id={`${discoveryId}-hint`} className="aid-prompt-hint">
                            {DISCOVERY_STEPS.filter((step) => step.level === discovery.value).map((step) => t(step.hintKey))}
                        </p>
                    </div>
                ) : null}
            </details>

        </section>
    );
}

/** The Fine-tune settings that differ from the defaults, in plain words (#2748). */
export function fineTuneSummaryOf(input: {
    energy: AgentSessionEnergy | null;
    bpm: { min: number | null; max: number | null } | null;
    discovery: AgentDiscoveryLevel | null;
    explicit: boolean;
    fillSimilar: boolean;
}, t: Translator<"Dj">): string[] {
    const items: string[] = [];
    if (input.energy) items.push(t("filter.energy", { energy: input.energy }));
    if (input.bpm && (input.bpm.min !== null || input.bpm.max !== null)) {
        const { min, max } = input.bpm;
        if (min !== null && max !== null) items.push(t("filter.bpmRange", { min, max }));
        else if (min !== null) items.push(t("prompt.sumBpmFrom", { min }));
        else if (max !== null) items.push(t("prompt.sumBpmTo", { max }));
    }
    if (input.discovery === "familiar") items.push(t("prompt.familiar"));
    if (input.discovery === "new") items.push(t("prompt.sumNewArtists"));
    if (input.explicit) items.push(t("prompt.sumExplicit"));
    if (input.fillSimilar) items.push(t("prompt.sumFill"));
    return items;
}

/**
 * Enter starts (or updates) the session from the sentence box; Shift+Enter adds a line. Never while
 * an input method is composing text, where Enter confirms the composition (#2747).
 */
export function isSubmitKey(event: {
    key: string;
    shiftKey: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    metaKey?: boolean;
    keyCode?: number;
    nativeEvent?: { isComposing?: boolean };
}): boolean {
    if (event.key !== "Enter" || event.shiftKey || event.altKey) return false;
    if (event.nativeEvent?.isComposing || event.keyCode === 229) return false;
    return true;
}

/**
 * The Tempo filter (#2327): a BPM range in the Adjust row. It edits the request's own tempo, the
 * same one a sentence like "around 122 BPM" sets, so it combines with any starter or sentence and
 * the BPM chip removes it. A half-typed or out-of-range number is not applied.
 */
function TempoFilter({
    bpm,
    onChange,
}: {
    bpm: NonNullable<AgentSessionRequest["bpm"]> | null;
    onChange: (next: NonNullable<AgentSessionRequest["bpm"]> | null) => void;
}) {
    const t = useTranslations("Dj");
    const id = useId();
    const propMin = bpm?.min ?? null;
    const propMax = bpm?.max ?? null;
    const [draft, setDraft] = useState({
        min: propMin === null ? "" : String(propMin),
        max: propMax === null ? "" : String(propMax),
    });
    const reading = readTempoDraft(draft.min, draft.max, t);

    // A change made elsewhere (the BPM chip, a new sentence, a starter) replaces what is typed here.
    // Adjusted during render, from the props last seen, so no effect or ref is needed.
    const [seen, setSeen] = useState({ min: propMin, max: propMax });
    if (seen.min !== propMin || seen.max !== propMax) {
        setSeen({ min: propMin, max: propMax });
        const typed = reading.kind === "range" ? reading.bpm : reading.kind === "clear" ? { min: null, max: null } : null;
        if (!typed || typed.min !== propMin || typed.max !== propMax) {
            setDraft({
                min: propMin === null ? "" : String(propMin),
                max: propMax === null ? "" : String(propMax),
            });
        }
    }

    const edit = (next: { min: string; max: string }) => {
        setDraft(next);
        const read = readTempoDraft(next.min, next.max, t);
        if (read.kind === "range") onChange(read.bpm);
        else if (read.kind === "clear") onChange(null);
    };
    const hasValue = draft.min !== "" || draft.max !== "";

    return (
        <div className="aid-prompt-adjust-tempo" data-testid="agent-session-tempo" role="group" aria-labelledby={`${id}-label`}>
            <div className="aid-prompt-adjust-tempo-fields">
                <span id={`${id}-label`} className="aid-prompt-chip-label">
                    {t("prompt.tempo")}
                </span>
                <input
                    type="text"
                    inputMode="numeric"
                    className="aid-prompt-tempo-input"
                    aria-label={t("prompt.tempoLow")}
                    aria-describedby={`${id}-note`}
                    placeholder={t("prompt.tempoFrom", { min: SESSION_TEMPO_MIN_BPM })}
                    maxLength={6}
                    value={draft.min}
                    onChange={(event) => edit({ ...draft, min: event.target.value })}
                />
                <span aria-hidden="true">{t("prompt.tempoTo")}</span>
                <input
                    type="text"
                    inputMode="numeric"
                    className="aid-prompt-tempo-input"
                    aria-label={t("prompt.tempoHigh")}
                    aria-describedby={`${id}-note`}
                    placeholder={t("prompt.tempoUpTo", { max: SESSION_TEMPO_MAX_BPM })}
                    maxLength={6}
                    value={draft.max}
                    onChange={(event) => edit({ ...draft, max: event.target.value })}
                />
                {hasValue ? (
                    <button
                        type="button"
                        className="aid-prompt-tempo-clear"
                        onClick={() => {
                            setDraft({ min: "", max: "" });
                            onChange(null);
                        }}
                    >
                        {t("prompt.tempoClear")}
                    </button>
                ) : null}
            </div>
            {reading.kind === "invalid" ? (
                <p className="aid-prompt-note aid-prompt-note--error" role="status">
                    {reading.message}
                </p>
            ) : null}
            <p id={`${id}-note`} className="aid-prompt-hint">
                {t("prompt.tempoNote")}
            </p>
        </div>
    );
}

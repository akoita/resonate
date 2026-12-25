"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  getTasteMemory,
  removeTasteSignalControl,
  resetTasteMemory,
  updateTasteMemorySettings,
  upsertTasteSignalControl,
  type ManualTasteSignalAction,
  type ProposedTasteEdit,
  type TasteDrift,
  type ListeningLane,
  type ListeningLaneContextKey,
  type ListeningLanesEmptyReason,
  type TasteMemoryContextSummary,
  type TasteMemoryResponse,
  type TasteMemorySettings,
  type TasteSignalControl,
} from "../../lib/api";
import { myMixNoLanesMessage } from "../../lib/agentMyMix";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import TasteDriftHint from "./TasteDriftHint";
import TasteEditSection from "./TasteEditSection";
import { controlLabel, controlRemoveLabel, driftProposal, isDeclaredControl } from "./tasteEdits";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";

type ToastFn = (toast: { type: "success" | "error" | "info" | "warning"; title: string; message: string }) => void;

type Props = {
  token: string | null | undefined;
  addToast: ToastFn;
};

const SIGNAL_TYPES: Array<"genre" | "mood" | "artist" | "scene" | "intent"> = [
  "genre",
  "mood",
  "artist",
  "scene",
  "intent",
];

type TasteMemorySummaryData = TasteMemoryResponse["summary"];
type TasteKey = Parameters<Translator<"TasteMemory">>[0];
type SummaryItem = { label: string; values: string[]; separator?: string };

const ENERGY_BAND_LABELS: Record<string, TasteKey> = { low: "energy.low", medium: "energy.medium", high: "energy.high" };
const TEMPO_BAND_LABELS: Record<string, TasteKey> = { slow: "tempo.slow", mid: "tempo.medium", medium: "tempo.medium", fast: "tempo.fast" };
const LOCAL_HOUR_LABELS: Record<TasteMemoryContextSummary["localHourBucket"], TasteKey> = {
  night: "time.night",
  morning: "time.morning",
  afternoon: "time.afternoon",
  evening: "time.evening",
};
const MAX_CONTEXT_ROWS = 8;
const MAX_CONTEXT_VALUES = 5;
const LANE_CONTEXT_LABELS: Record<ListeningLaneContextKey, TasteKey> = {
  "night:weekday": "time.nightWeekday",
  "night:weekend": "time.nightWeekend",
  "morning:weekday": "time.morningWeekday",
  "morning:weekend": "time.morningWeekend",
  "afternoon:weekday": "time.afternoonWeekday",
  "afternoon:weekend": "time.afternoonWeekend",
  "evening:weekday": "time.eveningWeekday",
  "evening:weekend": "time.eveningWeekend",
};
const LANE_ENERGY_LABELS: Record<NonNullable<ListeningLane["energyBand"]>, TasteKey> = {
  low: "energy.low",
  medium: "energy.medium",
  high: "energy.high",
};

function bandLabel(value: string, labels: Record<string, TasteKey>, t: Translator<"TasteMemory">) {
  const key = labels[value.trim().toLowerCase()];
  return key ? t(key) : value;
}

/** Older servers omit `tasteDrift`; treat that the same as no drift. */
export function tasteDriftOf(summary: TasteMemorySummaryData | null | undefined): TasteDrift | null {
  return summary?.tasteDrift ?? null;
}

export function buildTasteMemorySummaryItems(summary: TasteMemorySummaryData | null | undefined, t: Translator<"TasteMemory">): SummaryItem[] {
  if (!summary) return [];
  const items: SummaryItem[] = [
    { label: t("summary.genres"), values: summary.favoredGenres },
    { label: t("summary.moods"), values: summary.favoredMoods },
    { label: t("summary.artists"), values: summary.favoredArtists },
    { label: t("summary.energy"), values: (summary.favoredEnergyBands ?? []).map((value) => bandLabel(value, ENERGY_BAND_LABELS, t)) },
    { label: t("summary.tempo"), values: (summary.favoredTempoBands ?? []).map((value) => bandLabel(value, TEMPO_BAND_LABELS, t)) },
    { label: t("summary.intents"), values: summary.recentIntents },
    { label: t("summary.novelty"), values: [summary.noveltyPattern] },
    { label: t("summary.commerce"), values: [summary.commercePreference] },
  ];

  for (const context of (summary.contexts ?? []).slice(0, MAX_CONTEXT_ROWS)) {
    const values = [
      context.favoredGenres.length
        ? t("summary.contextGenres", { favoredGenres: context.favoredGenres.slice(0, MAX_CONTEXT_VALUES).join(", ") })
        : "",
      context.favoredMoods.length
        ? t("summary.contextMoods", { favoredMoods: context.favoredMoods.slice(0, MAX_CONTEXT_VALUES).join(", ") })
        : "",
    ].filter(Boolean);
    items.push({
      label: t("summary.contextLabel", { LOCAL_HOUR_LABELS: t(LOCAL_HOUR_LABELS[context.localHourBucket]), isWeekdayKind: (context.weekdayKind === "weekday") ? "yes" : "no" }),
      values,
      separator: " · ",
    });
  }

  return items;
}

export function clearTasteMemorySummary(summary: TasteMemorySummaryData): TasteMemorySummaryData {
  return {
    ...summary,
    favoredGenres: [],
    favoredMoods: [],
    favoredArtists: [],
    favoredEnergyBands: [],
    favoredTempoBands: [],
    contexts: [],
    listeningLanes: [],
    listeningLanesEmptyReason: "no_signals",
    tasteDrift: null,
    recentIntents: [],
    noveltyPattern: "Balanced discovery",
    commercePreference: "Listening first",
  };
}

export async function resetTasteMemoryState(args: {
  token: string;
  memory: TasteMemoryResponse;
  setMemory: (memory: TasteMemoryResponse) => void;
}): Promise<TasteMemoryResponse> {
  const settings = await resetTasteMemory(args.token);
  const updatedMemory = {
    ...args.memory,
    settings,
    controls: args.memory.controls.filter((control) => control.signalType !== "lane"),
    summary: clearTasteMemorySummary(args.memory.summary),
  };
  args.setMemory(updatedMemory);
  return updatedMemory;
}

export function TasteMemorySummary({ summary }: { summary: TasteMemorySummaryData | null | undefined }) {
  const t = useTranslations("TasteMemory");
  const items = buildTasteMemorySummaryItems(summary, t);
  return (
    <div className="taste-memory-grid">
      {items.map((item) => (
        <div className="taste-memory-stat" key={item.label}>
          <span>{item.label}</span>
          <strong>{item.values.length ? item.values.join(item.separator ?? ", ") : t("notEnough")}</strong>
        </div>
      ))}
    </div>
  );
}

export function buildListeningLaneContextLabels(lane: ListeningLane, t: Translator<"TasteMemory">): string[] {
  return Object.entries(lane.contexts)
    .filter((entry): entry is [string, number] => {
      const [key, weight] = entry;
      return key in LANE_CONTEXT_LABELS && weight !== undefined && Number.isFinite(weight) && weight > 0;
    })
    .sort((a, b) => b[1] - a[1])
    .map(([key]) => t(LANE_CONTEXT_LABELS[key as ListeningLaneContextKey]));
}

export function ListeningLaneSection({
  lanes,
  emptyReason,
  controls,
  saving,
  onHide,
  onRestore,
}: {
  lanes: ListeningLane[];
  /** Why there are no lanes (#2270); absent on an older server. */
  emptyReason?: ListeningLanesEmptyReason | null;
  controls: TasteSignalControl[];
  saving: boolean;
  onHide: (lane: ListeningLane) => void;
  onRestore: (lane: ListeningLane) => void;
}) {
  const tDj = useTranslations("Dj");
  const t = useTranslations("TasteMemory");
  return (
    <section className="taste-memory-lanes" data-testid="listening-lanes">
      <h4>{t("lanes.title")}</h4>
      {lanes.length ? (
        <>
          <p>{t("lanes.lead")}</p>
          <div className="taste-memory-lane-grid">
            {lanes.map((lane) => {
              const contextLabels = buildListeningLaneContextLabels(lane, t);
              const laneControl = controls.find((control) => control.signalType === "lane" && control.value === lane.id);
              return (
                <article className="taste-memory-lane" data-testid="listening-lane-card" key={lane.id}>
                  <strong>{lane.label}</strong>
                  <p>{contextLabels.length ? contextLabels.join(" · ") : t("lanes.none")}</p>
                  {lane.energyBand ? <p>{t("lanes.energy", { LANE_ENERGY_LABELS: t(LANE_ENERGY_LABELS[lane.energyBand]) })}</p> : null}
                  {lane.hidden ? (
                    laneControl ? (
                      <Button variant="ghost" onClick={() => onRestore(lane)} disabled={saving}>
                        {t("lanes.restore")}
                      </Button>
                    ) : (
                      <span>{t("lanes.hidden")}</span>
                    )
                  ) : (
                    <Button variant="ghost" onClick={() => onHide(lane)} disabled={saving}>
                      {t("lanes.hide")}
                    </Button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <p data-testid="listening-lanes-empty" data-reason={emptyReason ?? "unknown"}>
          {myMixNoLanesMessage(emptyReason, tDj)}
        </p>
      )}
    </section>
  );
}

export function filterGenericTasteControls(controls: TasteSignalControl[], lanes: ListeningLane[]) {
  const laneIds = new Set(lanes.map((lane) => lane.id));
  return controls.filter((control) => control.signalType !== "lane" || !laneIds.has(control.value));
}

export function TasteSignalControlList({
  controls,
  savingKey,
  onRestore,
}: {
  controls: TasteSignalControl[];
  savingKey: string | null;
  onRestore: (control: TasteSignalControl) => void;
}) {
  const say = useKnownText();
  const t = useTranslations("TasteMemory");
  return controls.length ? (
    <ul className="taste-memory-signal-list">
      {controls.map((control) => {
        const isLane = control.signalType === "lane";
        return (
          <li key={control.id}>
            <div>
              <strong>
                {isLane
                  ? t("lanes.hidden")
                  : control.signalType === "note" ? `\u201c${control.value}\u201d` : control.value}
              </strong>
              {isLane ? null : <span>{say(controlLabel(control))}</span>}
              {isDeclaredControl(control) ? (
                <span className="taste-memory-declared">
                  {t("declared")}
                </span>
              ) : null}
            </div>
            <Button
              variant="ghost"
              onClick={() => onRestore(control)}
              disabled={savingKey === control.id}
              aria-label={isLane
                ? t("lanes.restoreHidden")
                : `${say(controlRemoveLabel(control))}: ${control.value}`}
            >
              {say(controlRemoveLabel(control))}
            </Button>
          </li>
        );
      })}
    </ul>
  ) : (
    <div className="taste-memory-empty">{t("noControls")}</div>
  );
}

export default function TasteMemorySettingsPanel({ token, addToast }: Props) {
  const t = useTranslations("TasteMemory");
  const tCommon = useTranslations("Common");
  const [memory, setMemory] = useState<TasteMemoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [newSignalType, setNewSignalType] = useState<(typeof SIGNAL_TYPES)[number]>("genre");
  const [newSignalValue, setNewSignalValue] = useState("");
  const [newSignalAction, setNewSignalAction] = useState<ManualTasteSignalAction>("hidden");
  const [confirmReset, setConfirmReset] = useState(false);
  const [proposal, setProposal] = useState<{ key: string; items: ProposedTasteEdit[] } | null>(null);

  const load = async () => {
    if (!token) return;
    setLoading(true);
    try {
      setMemory(await getTasteMemory(token));
    } catch {
      addToast({
        type: "error",
        title: t("unavailable.title"),
        message: t("unavailable.message"),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- token changes are the reload boundary.
  }, [token]);

  const listeningLanes = memory?.summary.listeningLanes ?? [];
  const drift = tasteDriftOf(memory?.summary);
  const genericControls = filterGenericTasteControls(memory?.controls ?? [], listeningLanes);

  const updateSetting = async <K extends keyof Omit<TasteMemorySettings, "resetAt">>(
    key: K,
    value: TasteMemorySettings[K],
  ) => {
    if (!token || !memory) return;
    setSavingKey(key);
    const previous = memory;
    setMemory({ ...memory, settings: { ...memory.settings, [key]: value } });
    try {
      const settings = await updateTasteMemorySettings(token, { [key]: value });
      setMemory({ ...previous, settings });
      void recordProductAnalytics(token, "taste_memory.settings_updated", {
        source: "settings",
        subjectType: "taste_memory",
        payload: { setting: key, enabled: typeof value === "boolean" ? value : undefined },
      });
    } catch {
      setMemory(previous);
      addToast({ type: "error", title: t("notSaved.title"), message: tCommon("pleaseTryAgain") });
    } finally {
      setSavingKey(null);
    }
  };

  const addControl = async () => {
    if (!token || !newSignalValue.trim()) return;
    setSavingKey("signal");
    try {
      const control = await upsertTasteSignalControl(token, {
        signalType: newSignalType,
        value: newSignalValue,
        action: newSignalAction,
        source: "settings",
      });
      await load();
      setNewSignalValue("");
      void recordProductAnalytics(token, "taste_memory.signal_hidden", {
        source: "settings",
        subjectType: "taste_signal",
        payload: { signalType: control.signalType, action: control.action },
      });
      addToast({ type: "success", title: t("updated.title"), message: t("updated.message") });
    } catch {
      addToast({ type: "error", title: t("signalFailed.title"), message: t("signalFailed.message") });
    } finally {
      setSavingKey(null);
    }
  };

  const hideLane = async (lane: ListeningLane) => {
    if (!token) return;
    setSavingKey("lane");
    try {
      await upsertTasteSignalControl(token, {
        signalType: "lane",
        value: lane.id,
        action: "hidden",
        source: "settings",
      });
      await load();
      void recordProductAnalytics(token, "taste_memory.signal_hidden", {
        source: "settings",
        subjectType: "taste_signal",
        payload: { signalType: "lane", action: "hidden" },
      });
    } catch {
      addToast({ type: "error", title: t("laneFailed"), message: tCommon("pleaseTryAgain") });
    } finally {
      setSavingKey(null);
    }
  };

  const restoreControl = async (control: TasteSignalControl) => {
    if (!token) return;
    const controlSavingKey = control.signalType === "lane" ? "lane" : control.id;
    setSavingKey(controlSavingKey);
    try {
      await removeTasteSignalControl(token, control.id);
      await load();
      void recordProductAnalytics(token, "taste_memory.signal_restored", {
        source: "settings",
        subjectType: "taste_signal",
        payload: { signalType: control.signalType, action: control.action },
      });
    } catch {
      addToast({ type: "error", title: t("restoreFailed"), message: tCommon("pleaseTryAgain") });
    } finally {
      setSavingKey(null);
    }
  };

  const restoreLane = async (lane: ListeningLane) => {
    if (!token || !memory) return;
    const laneControl = memory.controls.find((control) => control.signalType === "lane" && control.value === lane.id);
    if (!laneControl) return;
    await restoreControl(laneControl);
  };

  const proposeMore = (signalType: "genre" | "mood", value: string) => {
    // Pre-fills the preview only; the listener still has to press Apply.
    setProposal({ key: `${signalType}:${value}:${Date.now()}`, items: [driftProposal(signalType, value)] });
  };

  const removeDriftBoost = async (controlId: string) => {
    const control = memory?.controls.find((candidate) => candidate.id === controlId);
    if (control) await restoreControl(control);
  };

  const confirmResetMemory = async () => {
    if (!token || !memory) return;
    setSavingKey("reset");
    try {
      await resetTasteMemoryState({ token, memory, setMemory });
      void recordProductAnalytics(token, "taste_memory.reset", {
        source: "settings",
        subjectType: "taste_memory",
        payload: { reset: true },
      });
      addToast({ type: "success", title: t("reset.done.title"), message: t("reset.done.message") });
    } catch {
      addToast({ type: "error", title: t("reset.failed"), message: tCommon("pleaseTryAgain") });
    } finally {
      setSavingKey(null);
      setConfirmReset(false);
    }
  };

  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <div>
          <h3 className="settings-section-title">{t("title")}</h3>
          <p className="home-subtitle">
            {t("lead")}
          </p>
        </div>
        <Button variant="ghost" onClick={load} disabled={loading || !token}>
          {loading ? t("refreshing") : t("refresh")}
        </Button>
      </div>

      <TasteMemorySummary summary={memory?.summary} />

      {memory ? (
        <ListeningLaneSection
          lanes={listeningLanes}
          emptyReason={memory.summary.listeningLanesEmptyReason}
          controls={memory.controls}
          saving={savingKey === "lane"}
          onHide={hideLane}
          onRestore={restoreLane}
        />
      ) : null}

      <div className="taste-memory-controls">
        <TasteToggle
          label={t("option.matching.label")}
          description={t("option.matching.description")}
          checked={memory?.settings.socialMatchingEnabled ?? false}
          disabled={!memory || savingKey === "socialMatchingEnabled"}
          onChange={(checked) => updateSetting("socialMatchingEnabled", checked)}
        />
        <TasteToggle
          label={t("option.city.label")}
          description={t("option.city.description")}
          checked={memory?.settings.citySceneDiscoveryEnabled ?? false}
          disabled={!memory || savingKey === "citySceneDiscoveryEnabled"}
          onChange={(checked) => updateSetting("citySceneDiscoveryEnabled", checked)}
        />
        <TasteToggle
          label={t("option.dj.label")}
          description={t("option.dj.description")}
          checked={memory?.settings.agentPlaybackTrainingEnabled ?? true}
          disabled={!memory || savingKey === "agentPlaybackTrainingEnabled"}
          onChange={(checked) => updateSetting("agentPlaybackTrainingEnabled", checked)}
        />
        <TasteToggle
          label={t("option.ai.label")}
          description={t("option.ai.description")}
          checked={memory?.settings.showAiGeneratedMusic ?? false}
          disabled={!memory || savingKey === "showAiGeneratedMusic"}
          onChange={(checked) => updateSetting("showAiGeneratedMusic", checked)}
        />
      </div>

      <div className="taste-memory-row">
        <label className="taste-memory-field">
          <span>{t("explanations")}</span>
          <select
            value={memory?.settings.recommendationExplanationPreference ?? "balanced"}
            disabled={!memory || savingKey === "recommendationExplanationPreference"}
            onChange={(event) =>
              updateSetting("recommendationExplanationPreference", event.target.value as TasteMemorySettings["recommendationExplanationPreference"])
            }
          >
            <option value="compact">{t("explain.compact")}</option>
            <option value="balanced">{t("explain.balanced")}</option>
            <option value="detailed">{t("explain.detailed")}</option>
          </select>
        </label>
      </div>

      {drift ? (
        <TasteDriftHint
          drift={drift}
          controls={memory?.controls ?? []}
          onProposeMore={proposeMore}
          onRemoveBoost={removeDriftBoost}
          busy={savingKey !== null}
        />
      ) : null}

      <TasteEditSection token={token} addToast={addToast} onApplied={setMemory} proposal={proposal} />

      <div className="taste-memory-editor">
        <div className="taste-memory-editor-inputs">
          <select value={newSignalType} onChange={(event) => setNewSignalType(event.target.value as typeof newSignalType)}>
            {SIGNAL_TYPES.map((type) => (
              <option key={type} value={type}>{t(`signal.${type}`)}</option>
            ))}
          </select>
          <select value={newSignalAction} onChange={(event) => setNewSignalAction(event.target.value as typeof newSignalAction)}>
            <option value="hidden">{t("hide")}</option>
            <option value="downranked">{t("downrank")}</option>
          </select>
          <input
            value={newSignalValue}
            onChange={(event) => setNewSignalValue(event.target.value)}
            placeholder={t("valuePlaceholder")}
          />
          <Button onClick={addControl} disabled={!newSignalValue.trim() || savingKey === "signal"}>
            {t("add")}
          </Button>
        </div>

        <TasteSignalControlList controls={genericControls} savingKey={savingKey} onRestore={restoreControl} />
      </div>

      <div className="taste-memory-danger">
        <div>
          <strong>{t("reset.title")}</strong>
          <p>{t("reset.lead")}</p>
        </div>
        <Button variant="ghost" onClick={() => setConfirmReset(true)} disabled={!memory || savingKey === "reset"}>
          {t("reset.button")}
        </Button>
      </div>

      <ConfirmDialog
        isOpen={confirmReset}
        title={t("reset.confirmTitle")}
        message={t("reset.confirmBody")}
        confirmLabel={t("reset.button")}
        variant="warning"
        onConfirm={confirmResetMemory}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}

function TasteToggle({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="taste-memory-toggle">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
    </label>
  );
}

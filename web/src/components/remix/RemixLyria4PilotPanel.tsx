"use client";

import { useId, type KeyboardEvent } from "react";
import type {
  Lyria4AccompanimentJobView,
  Lyria4JobDecision,
  Lyria4PreservationVerification,
  Lyria4QuoteResponse,
} from "../../lib/api";
import { formatCents } from "./RemixPartsSection";
import {
  describeLyria4IsolationMode,
  describeLyria4JobState,
  LYRIA4_PILOT_ROLES,
  lyria4ComparisonShortcut,
  resolveAvailableAuditionModes,
  type Lyria4AuditionMode,
  type Lyria4SectionSelection,
} from "../../lib/lyria4Comparison";
import { activeLocale } from "../../i18n/format";

export type RemixLyria4PilotSectionOption = {
  index: number;
  label: string;
};

export type RemixLyria4PilotModel = {
  trackTitle: string;
  selection: Lyria4SectionSelection;
  sections: RemixLyria4PilotSectionOption[];
  selectedSectionIndex: number;
  onSelectSection(index: number): void;
  bars: number;
  onBarsChange(bars: number): void;
  role: string;
  onRoleChange(role: string): void;
  prompt: string;
  onPromptChange(prompt: string): void;
  quote: Lyria4QuoteResponse | null;
  quoting: boolean;
  submitting: boolean;
  onRequestQuote(): void;
  onCancelQuote(): void;
  onConfirmGenerate(): void;
  jobs: Lyria4AccompanimentJobView[];
  selectedJobId: string | null;
  onSelectJob(jobId: string): void;
  auditionMode: Lyria4AuditionMode;
  auditionPlaying: boolean;
  levelMatchEnabled: boolean;
  levelMatchGainDb: number | null;
  onSelectAuditionMode(mode: Lyria4AuditionMode): void;
  onToggleAuditionPlayback(): void;
  onToggleLevelMatch(): void;
  onCancelJob(jobId: string): void;
  onReconcileJob(jobId: string): void;
  onDecideJob(jobId: string, decision: Lyria4JobDecision): void;
  canUndoDecision: boolean;
  onUndoDecision(): void;
  preservation: Lyria4PreservationVerification | null;
  verifyingPreservation: boolean;
  onVerifyPreservation(jobId: string): void;
  error: { code?: string | null; message: string } | null;
  busyAction: boolean;
};

const AUDITION_MODE_LABELS: Record<Lyria4AuditionMode, { short: string; name: string }> = {
  untouched_a: { short: "A · Untouched", name: "Compare A: untouched source performance" },
  mixed_b: { short: "B · With AI take", name: "Compare B: untouched performance mixed with AI take" },
  solo_ai: { short: "Solo · AI take", name: "Solo the isolated AI accompaniment take" },
  separate_candidate: {
    short: "Audition separately",
    name: "Audition non-isolated candidate separately from untouched performance",
  },
};

function formatDbTrim(gainDb: number | null): string {
  if (gainDb === null || !Number.isFinite(gainDb)) return "0.0 dB";
  const sign = gainDb > 0 ? "+" : "";
  return `${sign}${gainDb.toFixed(1)} dB`;
}

function decisionBadgeText(decision: string): string {
  switch (decision) {
    case "kept":
      return "Kept privately";
    case "discarded":
      return "Discarded";
    default:
      return "Undecided";
  }
}

export function RemixLyria4PilotPanel({
  model,
  locked,
}: {
  model: RemixLyria4PilotModel;
  locked: boolean;
}) {
  const sectionId = useId();
  const barsId = useId();
  const roleId = useId();
  const promptId = useId();
  const takeSelectId = useId();
  const headingId = useId();
  const selectionHintId = useId();

  const selectedJob =
    model.jobs.find((job) => job.id === model.selectedJobId) ??
    model.jobs[0] ??
    null;
  const stateSummary = describeLyria4JobState(selectedJob, model.error);
  const isolation = selectedJob
    ? describeLyria4IsolationMode(selectedJob.outputIsolationStatus)
    : null;
  const auditionModes = resolveAvailableAuditionModes(selectedJob);
  const quoteDisabled =
    locked ||
    model.quoting ||
    model.submitting ||
    !model.selection.valid ||
    model.prompt.trim().length === 0;

  const handleRegionKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const tag = target?.tagName.toLowerCase();
    const typing =
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      Boolean(target?.isContentEditable);

    const shortcut = lyria4ComparisonShortcut({
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      typing,
      job: selectedJob,
    });
    if (!shortcut) return;

    event.preventDefault();
    if (shortcut.kind === "switch_mode") {
      model.onSelectAuditionMode(shortcut.mode);
      return;
    }
    if (shortcut.kind === "undo") {
      if (model.canUndoDecision) model.onUndoDecision();
      return;
    }
    if (!selectedJob || locked) return;
    if (shortcut.kind === "keep") {
      model.onDecideJob(selectedJob.id, "kept");
      return;
    }
    if (shortcut.kind === "discard") {
      model.onDecideJob(selectedJob.id, "discarded");
    }
  };

  const handleToolbarArrowNav = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
    );
    if (buttons.length === 0) return;
    const currentIdx = buttons.findIndex((btn) => btn === document.activeElement);
    if (currentIdx < 0) return;

    event.preventDefault();
    let nextIdx = currentIdx;
    if (event.key === "ArrowRight") nextIdx = (currentIdx + 1) % buttons.length;
    else if (event.key === "ArrowLeft")
      nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = buttons.length - 1;
    buttons[nextIdx]?.focus();
  };

  return (
    <section
      aria-labelledby={headingId}
      onKeyDown={handleRegionKeyDown}
      className="mt-5 rounded-lg border border-white/15 bg-zinc-950/90 p-4 text-zinc-100 remix-lyria4-pilot-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={headingId} className="text-sm font-semibold text-white">
            Private Pilot · Lyria 4 Accompaniment
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            Cleared instrumental fixture trial. Generated takes stay private to this project and are blocked from publishing or export.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-neutral-200 remix-lyria4-badge-ai">
            AI-generated material
          </span>
          <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 remix-lyria4-badge-private">
            Private pilot only
          </span>
        </div>
      </div>

      {/* Section, bar window, instrument role, and private prompt */}
      <fieldset className="mt-3 grid grid-cols-1 gap-2.5 border-0 p-0 sm:grid-cols-2">
        <legend className="sr-only">Accompaniment selection</legend>
        <div>
          <label
            htmlFor={sectionId}
            className="block text-xs font-medium text-zinc-300"
          >
            Song section
          </label>
          <select
            id={sectionId}
            aria-describedby={selectionHintId}
            disabled={locked}
            value={model.selectedSectionIndex}
            onChange={(event) =>
              model.onSelectSection(Number.parseInt(event.target.value, 10) || 0)
            }
            className="mt-1 min-h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-section-select"
          >
            {model.sections.length > 0 ? (
              model.sections.map((section) => (
                <option key={section.index} value={section.index}>
                  {section.label}
                </option>
              ))
            ) : (
              <option value={0}>Start (Bar 1)</option>
            )}
          </select>
        </div>

        <div>
          <label
            htmlFor={barsId}
            className="block text-xs font-medium text-zinc-300"
          >
            Length (bars)
          </label>
          <select
            id={barsId}
            aria-describedby={selectionHintId}
            disabled={locked}
            value={model.bars}
            onChange={(event) =>
              model.onBarsChange(Number.parseInt(event.target.value, 10) || 8)
            }
            className="mt-1 min-h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-bars-select"
          >
            <option value={4}>4 bars</option>
            <option value={8}>8 bars</option>
            <option value={12}>12 bars</option>
          </select>
        </div>

        <div>
          <label
            htmlFor={roleId}
            className="block text-xs font-medium text-zinc-300"
          >
            Accompaniment instrument
          </label>
          <select
            id={roleId}
            disabled={locked}
            value={model.role}
            onChange={(event) => model.onRoleChange(event.target.value)}
            className="mt-1 min-h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-role-select"
          >
            {LYRIA4_PILOT_ROLES.map((role) => (
              <option key={role} value={role}>
                {role[0].toUpperCase() + role.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={promptId}
            className="block text-xs font-medium text-zinc-300"
          >
            Private prompt (never saved in database)
          </label>
          <input
            id={promptId}
            type="text"
            maxLength={500}
            disabled={locked}
            value={model.prompt}
            onChange={(event) => model.onPromptChange(event.target.value)}
            placeholder="Crisp brushed jazz percussion locking to the piano pocket"
            className="mt-1 min-h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-prompt-input"
          />
        </div>
      </fieldset>

      <p
        id={selectionHintId}
        className={`mt-2 text-xs ${
          model.selection.valid ? "text-zinc-400" : "text-red-300"
        } remix-lyria4-selection-summary`}
      >
        Selection: {model.selection.sectionLabel} · Start{" "}
        {model.selection.startSeconds.toFixed(1)}s · Duration{" "}
        {model.selection.durationSeconds.toFixed(1)}s
        {model.selection.reason ? ` — ${model.selection.reason}` : ""}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={quoteDisabled}
          aria-disabled={quoteDisabled || undefined}
          onClick={() => model.onRequestQuote()}
          className="min-h-8 rounded-md border border-ds-primary/50 bg-ds-primary-container/25 px-3 py-1.5 text-xs font-medium text-ds-primary transition-colors hover:bg-ds-primary-hover/40 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-quote-btn"
        >
          {model.quoting ? "Getting quote…" : "Review quote"}
        </button>
      </div>

      {/* Explicit pre-confirmation quote disclosure */}
      {model.quote && (
        <div
          role="region"
          aria-label="Quote confirmation"
          className="mt-3 rounded-md border border-amber-400/40 bg-amber-500/10 p-3 text-xs remix-lyria4-quote-card"
        >
          <div className="font-semibold text-amber-100">
            Confirm outgoing selection and quote before generating
          </div>
          <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-zinc-200 sm:grid-cols-2">
            <div>
              <dt className="inline text-zinc-400">Source recording: </dt>
              <dd className="inline font-medium">{model.trackTitle}</dd>
            </div>
            <div>
              <dt className="inline text-zinc-400">Selection: </dt>
              <dd className="inline font-medium">
                Bars {model.quote.startBar}–
                {model.quote.startBar + model.quote.bars - 1} (
                {model.quote.startSeconds.toFixed(1)}s,{" "}
                {model.quote.durationSeconds.toFixed(1)}s)
              </dd>
            </div>
            <div>
              <dt className="inline text-zinc-400">Provider: </dt>
              <dd className="inline font-medium">
                {model.quote.provider} ({model.quote.transportMode})
              </dd>
            </div>
            <div>
              <dt className="inline text-zinc-400">Quoted cost: </dt>
              <dd className="inline font-semibold text-amber-200">
                {formatCents(model.quote.quotedCostCents)}
              </dd>
            </div>
            <div>
              <dt className="inline text-zinc-400">Input digest: </dt>
              <dd className="inline font-mono text-[11px] text-zinc-300">
                {model.quote.inputHash.slice(0, 12)}…
              </dd>
            </div>
            <div>
              <dt className="inline text-zinc-400">Accompaniment: </dt>
              <dd className="inline font-medium">{model.quote.accompanimentRole}</dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={locked || model.submitting}
              onClick={() => model.onConfirmGenerate()}
              className="min-h-8 rounded-md bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 remix-lyria4-confirm-btn"
            >
              {model.submitting
                ? "Submitting job…"
                : `Confirm & generate (${formatCents(model.quote.quotedCostCents)})`}
            </button>
            <button
              type="button"
              disabled={model.submitting}
              onClick={() => model.onCancelQuote()}
              className="min-h-8 rounded-md border border-zinc-600 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:border-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-cancel-quote-btn"
            >
              Cancel quote
            </button>
          </div>
        </div>
      )}

      {/* Reopen saved takes without extra charge */}
      {model.jobs.length > 0 && (
        <div className="mt-3 flex flex-wrap items-end justify-between gap-2 border-t border-zinc-800 pt-3">
          <div className="min-w-[12rem] flex-1">
            <label
              htmlFor={takeSelectId}
              className="block text-xs font-medium text-zinc-300"
            >
              Saved pilot takes (reopen at 0¢ extra charge)
            </label>
            <select
              id={takeSelectId}
              value={selectedJob?.id ?? ""}
              onChange={(event) => model.onSelectJob(event.target.value)}
              className="mt-1 min-h-8 w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-takes-select"
            >
              {model.jobs.map((job, idx) => (
                <option key={job.id} value={job.id}>
                  Take {model.jobs.length - idx} · {job.accompanimentRole} · Bars{" "}
                  {job.startBar}–{job.startBar + job.bars - 1} · {job.status} ·{" "}
                  {decisionBadgeText(job.decisionState)}
                </option>
              ))}
            </select>
          </div>
          {model.canUndoDecision && (
            <button
              type="button"
              disabled={locked || model.busyAction}
              onClick={() => model.onUndoDecision()}
              className="min-h-8 rounded-md border border-zinc-600 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 transition-colors hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-undo-btn"
            >
              Undo decision (0¢)
            </button>
          )}
        </div>
      )}

      {/* Honest status banner: pending, denied, cancelled, failed, or ready */}
      <div
        role="status"
        aria-live="polite"
        className={`mt-3 rounded-md border px-3 py-2 text-xs remix-lyria4-status remix-lyria4-status-${stateSummary.category}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-white">{stateSummary.headline}</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-medium text-zinc-200">
            {stateSummary.badge}
          </span>
        </div>
        <p className="mt-1 text-zinc-300">{stateSummary.explanation}</p>
        {selectedJob && (stateSummary.canCancel || stateSummary.canReconcile) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {stateSummary.canCancel && (
              <button
                type="button"
                disabled={locked || model.busyAction}
                onClick={() => model.onCancelJob(selectedJob.id)}
                className="min-h-8 rounded-md border border-red-400/50 bg-red-500/15 px-2.5 py-1 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 remix-lyria4-cancel-job-btn"
              >
                Cancel job & refund
              </button>
            )}
            {stateSummary.canReconcile && (
              <button
                type="button"
                disabled={locked || model.busyAction}
                onClick={() => model.onReconcileJob(selectedJob.id)}
                className="min-h-8 rounded-md border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-100 transition-colors hover:bg-amber-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 remix-lyria4-reconcile-btn"
              >
                Reconcile status before retry
              </button>
            )}
          </div>
        )}
      </div>

      {/* Level-matched A/B, Solo, Separate audition & sample-preservation gate */}
      {selectedJob && selectedJob.status === "completed" && isolation && (
        <div className="mt-3 space-y-2.5 rounded-md border border-zinc-800 bg-zinc-900/60 p-3 text-xs remix-lyria4-compare-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-zinc-200">
              {isolation.badge} · AI take ({selectedJob.provider}) ·{" "}
              {decisionBadgeText(selectedJob.decisionState)}
            </span>
            <span className="text-[11px] text-zinc-400">
              Reopened & compared at 0¢ extra cost
            </span>
          </div>

          {auditionModes.length > 0 && (
            <>
              <div
                role="toolbar"
                aria-label="Compare untouched performance and AI accompaniment"
                onKeyDown={handleToolbarArrowNav}
                className="flex flex-wrap items-center gap-1.5 remix-lyria4-compare-toolbar"
              >
                {auditionModes.map((mode) => {
                  const active = model.auditionMode === mode;
                  const meta = AUDITION_MODE_LABELS[mode];
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      aria-label={meta.name}
                      onClick={() => model.onSelectAuditionMode(mode)}
                      className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-mode-${mode} ${
                        active
                          ? "border-ds-primary bg-ds-primary-container/35 text-white"
                          : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white"
                      }`}
                    >
                      {meta.short}
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-pressed={model.auditionPlaying}
                  onClick={() => model.onToggleAuditionPlayback()}
                  className="min-h-8 rounded-md border border-emerald-400/50 bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-100 transition-colors hover:bg-emerald-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 remix-lyria4-play-btn"
                >
                  {model.auditionPlaying ? "Stop compare" : "Play compare"}
                </button>
                <button
                  type="button"
                  aria-pressed={model.levelMatchEnabled}
                  onClick={() => model.onToggleLevelMatch()}
                  className={`min-h-8 rounded-md border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-level-match-btn ${
                    model.levelMatchEnabled
                      ? "border-sky-400/60 bg-sky-500/20 text-sky-100"
                      : "border-zinc-700 bg-zinc-900 text-zinc-400"
                  }`}
                >
                  Level-match ({formatDbTrim(model.levelMatchGainDb)})
                </button>
              </div>

              {isolation.canMixOverSource ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-2">
                  <button
                    type="button"
                    disabled={model.verifyingPreservation}
                    onClick={() => model.onVerifyPreservation(selectedJob.id)}
                    className="min-h-8 rounded-md border border-zinc-600 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 transition-colors hover:border-zinc-400 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-verify-btn"
                  >
                    {model.verifyingPreservation
                      ? "Verifying samples…"
                      : "Verify source preservation before mastering"}
                  </button>
                  {model.preservation && model.preservation.jobId === selectedJob.id && (
                    <span
                      className={`text-xs font-medium ${
                        model.preservation.report.intact
                          ? "text-emerald-300"
                          : "text-red-300"
                      } remix-lyria4-preservation-status`}
                    >
                      {model.preservation.report.intact
                        ? `Source unchanged outside edit fades (${model.preservation.report.checkedSamples.toLocaleString(activeLocale())} samples verified)`
                        : `Source mismatch detected (${model.preservation.report.mismatchedSamples} samples)`}
                    </span>
                  )}
                </div>
              ) : (
                <p className="rounded border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200 remix-lyria4-separate-only-note">
                  Audition separately only: non-isolated takes cannot be mixed over or kept in your project.
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-2">
                <div className="flex flex-wrap items-center gap-2">
                  {isolation.canKeepInProject && (
                    <button
                      type="button"
                      disabled={
                        locked ||
                        model.busyAction ||
                        selectedJob.decisionState === "kept"
                      }
                      onClick={() => model.onDecideJob(selectedJob.id, "kept")}
                      className="min-h-8 rounded-md border border-emerald-400/60 bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/35 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 remix-lyria4-keep-btn"
                    >
                      {selectedJob.decisionState === "kept"
                        ? "Kept in private project"
                        : "Keep in private project"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      locked ||
                      model.busyAction ||
                      selectedJob.decisionState === "discarded"
                    }
                    onClick={() => model.onDecideJob(selectedJob.id, "discarded")}
                    className="min-h-8 rounded-md border border-zinc-600 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 transition-colors hover:border-red-400/60 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-primary remix-lyria4-discard-btn"
                  >
                    {selectedJob.decisionState === "discarded"
                      ? "Discarded"
                      : "Discard take"}
                  </button>
                </div>
                <span className="text-[11px] text-zinc-500">
                  Keys: A/B compare · S solo · K keep · D discard · Ctrl/⌘+Z undo
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

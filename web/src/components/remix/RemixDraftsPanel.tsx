"use client";

import { useKnownText } from "../../i18n/CatalogProvider";
import type { MouseEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { formatDraftCost } from "../../lib/remixFormat";
import { provenanceChip } from "../../lib/remixIntent";
import { peaksToSvgPath } from "./RemixSessionLanes";
import { activeLocale } from "../../i18n/format";
import type { Translator } from "../../i18n/translator";

export type RemixDraftStatus = "queued" | "failed" | "completed" | "no_output";

export type RemixCurrentDraft = {
  status: RemixDraftStatus;
  failureMessage: string | null;
  /** "Stem mix render" | "AI draft" | a transform label. */
  kindLabel: string;
  /** Raw grounding value (e.g. "stem_audio"); rendered as a short chip. */
  provenance: string | null;
  /**
   * Parts the render added on top of the stems (#1902,
   * `renderMetadata.addedParts`), e.g. ["beat"]; absent/null = none.
   */
  addedParts?: string[] | null;
  /** Full honest grounding description (groundingDescription). */
  groundingDetail: string | null;
  transformNote: string | null;
  costUsd: number | null;
  completedAt: string | null;
  peaks: number[] | null;
  playing: boolean;
  loading: boolean;
  /**
   * True when this render carries the inaudible Resonate mark (#2573,
   * `renderMetadata.watermark.status === "embedded"`). Drives the disclosure
   * shown before every export (#2574).
   */
  watermarked?: boolean;
};

/**
 * Shown above Publish/Export whenever the current draft is marked (#2574).
 * It must stay true to the code: the mark is a random token that points at
 * the render record of this project, and holds no name, wallet or email.
 */
export const WATERMARK_DISCLOSURE: Parameters<Translator<"Remix">>[0] =
  "drafts.watermark";
export const WATERMARK_DISCLOSURE_LINK_LABEL: Parameters<Translator<"Remix">>[0] = "drafts.watermarkLink";
export const WATERMARK_DISCLOSURE_HREF = "/help/remix-studio";

export type RemixDraftVersion = {
  /** Playback key only — never rendered. */
  jobId: string;
  /** What the version is ("Stem mix render", "AI layer added", …). */
  label: string;
  provenance: string | null;
  costUsd: number | null;
  completedAt: string | null;
  peaks: number[] | null;
  playing: boolean;
  loading: boolean;
};

export type RemixDraftPublishAction = {
  enabled: boolean;
  reason: string | null;
  busy: boolean;
  /** Stable analytics code for the current availability. */
  reasonCode: string;
  onClick(): void;
  /** Called instead of onClick while unavailable (demand-signal analytics). */
  onLockedClick(): void;
};

export type RemixDraftExportAction = {
  enabled: boolean;
  reason: string | null;
  busy: boolean;
  onClick(): void;
  /** Called instead of onClick while locked (demand-signal analytics). */
  onLockedClick(): void;
};

export type RemixDraftsPanelProps = {
  current: RemixCurrentDraft | null;
  versions: RemixDraftVersion[];
  onPlayCurrent(): void;
  onPlayVersion(jobId: string): void;
  /**
   * Asks to delete a PREVIOUS version (#1910); the editor confirms first.
   * Absent = no delete actions. The current draft is never deletable
   * (regenerate instead), and a published remix hides them.
   */
  onRequestDeleteVersion?(jobId: string): void;
  publish: RemixDraftPublishAction;
  exportAction: RemixDraftExportAction;
  /**
   * "Export stems" (#2550, Pro): the draft's pre-master stems as a zip.
   * Absent = hidden (Pro off).
   */
  stemsExport?: RemixDraftExportAction;
  /** Published remixes hide publish/export (the editor banner covers it). */
  published: boolean;
  /** Shown when there is no draft yet. */
  emptyHint: string;
  /** Clock for relative times; defaults to Date.now(). */
  now?: number;
};

/** Delete-version confirm copy (#1910). */
export const DELETE_VERSION_CONFIRM_TITLE: Parameters<Translator<"Remix">>[0] = "drafts.deleteAsk";
export const DELETE_VERSION_CONFIRM_MESSAGE: Parameters<Translator<"Remix">>[0] = "drafts.deleteBody";

/**
 * Optimistic version deletes (#1910): job ids whose delete is in flight.
 * Pure set updates so the removal and its rollback are testable.
 */
export function withPendingDelete(
  pending: ReadonlySet<string>,
  jobId: string,
): ReadonlySet<string> {
  if (pending.has(jobId)) return pending;
  return new Set([...pending, jobId]);
}

/** Settles a delete: success or rollback both stop hiding the version. */
export function withoutPendingDelete(
  pending: ReadonlySet<string>,
  jobId: string,
): ReadonlySet<string> {
  if (!pending.has(jobId)) return pending;
  const next = new Set(pending);
  next.delete(jobId);
  return next;
}

/** Versions still shown: every entry whose delete is not in flight. */
export function visibleDraftVersions<T extends { jobId: string }>(
  entries: readonly T[],
  pending: ReadonlySet<string>,
): T[] {
  return entries.filter((entry) => !pending.has(entry.jobId));
}

/** The delete button's accessible name: when the version was made. */
export function deleteVersionLabel(
  version: Pick<RemixDraftVersion, "label" | "completedAt">,
  t: Translator<"Remix">,
  now?: number,
): string {
  const when = formatCompletedAt(version.completedAt, now, t);
  return when
    ? t("drafts.deleteFrom", { when })
    : t("drafts.deleteLabel", { label: version.label });
}

/**
 * Completion time: relative within the last day ("just now", "5 min ago",
 * "3 h ago"), absolute ("Sep 24, 10:15 AM") beyond that. Null when unknown.
 */
export function formatCompletedAt(
  iso: string | null | undefined,
  now: number = Date.now(), t: Translator<"Remix">,
): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  const time = at.getTime();
  if (!Number.isFinite(time)) return null;
  const elapsedSec = (now - time) / 1000;
  if (elapsedSec < 60) return t("justNow");
  if (elapsedSec < 3600) return t("minAgo", { elapsedSec: Math.floor(elapsedSec / 60) });
  if (elapsedSec < 86400) return t("hoursAgo", { elapsedSec: Math.floor(elapsedSec / 3600) });
  return at.toLocaleString(activeLocale(), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Click handler for an action that stays focusable and explained while
 * unavailable: an unavailable click records the demand signal and never runs
 * the action.
 */
export function gatedClickHandler(action: {
  enabled: boolean;
  onClick(): void;
  onLockedClick(): void;
}): (event: Pick<MouseEvent, "preventDefault">) => void {
  return (event) => {
    if (!action.enabled) {
      event.preventDefault();
      action.onLockedClick();
      return;
    }
    action.onClick();
  };
}

function playLabel(state: { playing: boolean; loading: boolean }, t: Translator<"Remix">): string {
  if (state.loading) return t("loading");
  return state.playing ? t("stop") : t("playWord");
}

/**
 * The draft's provenance chip (#1902): a stem render with the studio's
 * synthesized beat reads "Your stems + your beat" (neither AI nor source
 * audio); otherwise the grounding's chip.
 */
export function draftProvenanceChip(
  grounding: string | null | undefined,
  t: Translator<"Remix">,
  addedParts?: readonly string[] | null,
): ReturnType<typeof provenanceChip> {
  const chip = provenanceChip(grounding);
  if (chip && grounding === "stem_audio" && addedParts?.includes("beat")) {
    return { ...chip, label: t("drafts.yourStems") };
  }
  return chip;
}

function ProvenanceChip({
  grounding,
  addedParts,
}: {
  grounding: string | null;
  addedParts?: readonly string[] | null;
}) {
  const t = useTranslations("Remix");
  const say = useKnownText();
  const chip = draftProvenanceChip(grounding, t, addedParts);
  if (!chip) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium remix-provenance-chip remix-provenance-chip--${chip.tone} ${
        chip.tone === "stems"
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
          : "border-ds-primary/40 bg-ds-primary-container/10 text-ds-primary"
      }`}
    >
      {say(chip.label)}
    </span>
  );
}

function MiniWaveform({ peaks, className }: { peaks: number[] | null; className: string }) {
  if (!peaks || peaks.length === 0) return null;
  const path = peaksToSvgPath(peaks, 200, 32);
  if (!path) return null;
  return (
    <svg
      viewBox="0 0 200 32"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={`block w-full ${className}`}
    >
      <path d={path} className="fill-neutral-300/60" />
    </svg>
  );
}

function CurrentDraftCard({
  draft,
  onPlay,
  now,
  footer,
}: {
  draft: RemixCurrentDraft;
  onPlay(): void;
  now: number | undefined;
  /** Publish/Export row, rendered as the card footer. */
  footer: ReactNode;
}) {
  const t = useTranslations("Remix");
  const settled = draft.status === "completed" || draft.status === "no_output";
  const cost = settled ? formatDraftCost(draft.costUsd) : null;
  const when = settled ? formatCompletedAt(draft.completedAt, now, t) : null;
  return (
    <div
      className={`rounded-md border border-zinc-800 bg-zinc-950 p-4 remix-current-draft remix-current-draft--${draft.status}`}
    >
      {/* Details on the left, playback on the right (sm+); stacked below. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-zinc-100">{draft.kindLabel}</div>
          {settled && (draft.provenance || cost || when) && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <ProvenanceChip
                grounding={draft.provenance}
                addedParts={draft.addedParts}
              />
              {cost && <span className="remix-draft-cost">{cost}</span>}
              {when && <span className="remix-draft-time">{when}</span>}
            </div>
          )}

          {draft.status === "queued" && (
            <p role="status" className="mt-2 text-sm text-zinc-300 remix-draft-queued">
              <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-neutral-300 align-middle" />
              {t("drafts.inProgress")}
            </p>
          )}
          {draft.status === "failed" && (
            <div className="mt-2 text-sm remix-draft-failed">
              <p className="text-red-300">
                {draft.failureMessage ?? t("drafts.failed")}
              </p>
              <p className="mt-1 text-xs text-zinc-500">{t("drafts.retry")}</p>
            </div>
          )}
          {draft.status === "no_output" && (
            <p className="mt-2 text-xs text-zinc-500 remix-draft-no-output">
              {t("drafts.noOutput")}
            </p>
          )}

          {settled && draft.transformNote && (
            <p className="mt-2 text-xs text-zinc-400 remix-generation-transform">
              {draft.transformNote}
            </p>
          )}
          {settled && draft.groundingDetail && (
            <details className="mt-2 text-xs remix-generation-grounding">
              <summary className="cursor-pointer text-zinc-500 hover:text-zinc-300">
                {t("drafts.how")}
              </summary>
              <p className="mt-1 text-zinc-400">{draft.groundingDetail}</p>
            </details>
          )}
        </div>
        {draft.status === "completed" && (
          <button
            type="button"
            className="ui-btn ui-btn-ghost shrink-0 self-start remix-draft-playback-btn"
            aria-label={draft.playing ? t("drafts.stopAria") : t("drafts.playAria")}
            aria-busy={draft.loading || undefined}
            onClick={onPlay}
          >
            {playLabel(draft, t)}
          </button>
        )}
      </div>

      {draft.status === "completed" && (
        <MiniWaveform peaks={draft.peaks} className="mt-3 h-10 remix-draft-waveform" />
      )}

      {footer}
    </div>
  );
}

export function RemixDraftsPanel(props: RemixDraftsPanelProps) {
  const t = useTranslations("Remix");
  const {
    current,
    versions,
    onPlayCurrent,
    onPlayVersion,
    onRequestDeleteVersion,
    publish,
    exportAction,
    stemsExport,
    published,
    emptyHint,
    now,
  } = props;

  return (
    <section
      className="bg-zinc-900 border border-zinc-800 rounded-lg p-5 remix-drafts-panel"
      aria-label={t("drafts.title")}
    >
      <h2 className="text-lg font-semibold text-white mb-3">{t("drafts.title")}</h2>

      {current ? (
        <CurrentDraftCard
          draft={current}
          onPlay={onPlayCurrent}
          now={now}
          footer={
            // Publish/Export belong to a draft: with none yet, the empty hint
            // already says what to do, so no locked buttons compete with it.
            !published && (
              <div className="mt-4 border-t border-zinc-800 pt-3 remix-draft-actions">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="ui-btn ui-btn-primary ui-btn-sm remix-action-publish"
                    aria-disabled={!publish.enabled || undefined}
                    aria-busy={publish.busy || undefined}
                    data-reason-code={publish.enabled ? undefined : publish.reasonCode}
                    onClick={gatedClickHandler(publish)}
                  >
                    {publish.busy ? t("drafts.publishing") : t("drafts.publish")}
                  </button>
                  {exportAction.enabled ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost ui-btn-sm remix-action-export"
                      aria-busy={exportAction.busy || undefined}
                      onClick={gatedClickHandler(exportAction)}
                    >
                      {exportAction.busy ? t("exporting") : t("drafts.exportAudio")}
                    </button>
                  ) : (
                    // Honest locked state (#1323): the click records the demand
                    // signal but never attempts the download.
                    <button
                      type="button"
                      aria-disabled="true"
                      aria-busy={exportAction.busy || undefined}
                      title={exportAction.reason ?? undefined}
                      className="ui-btn ui-btn-ghost ui-btn-sm opacity-60 cursor-not-allowed remix-action-unavailable remix-action-unavailable--export"
                      onClick={gatedClickHandler(exportAction)}
                    >
                      {exportAction.busy ? t("exporting") : t("drafts.exportAudio")}
                      {exportAction.reason && (
                        <span className="sr-only"> — {exportAction.reason}</span>
                      )}
                    </button>
                  )}
                  {stemsExport && (
                    <button
                      type="button"
                      className={`ui-btn ui-btn-ghost ui-btn-sm remix-action-export-stems ${
                        stemsExport.enabled ? "" : "opacity-60 cursor-not-allowed"
                      }`}
                      aria-disabled={!stemsExport.enabled || undefined}
                      aria-busy={stemsExport.busy || undefined}
                      title={stemsExport.enabled ? undefined : (stemsExport.reason ?? undefined)}
                      onClick={gatedClickHandler(stemsExport)}
                    >
                      {stemsExport.busy ? t("exporting") : t("drafts.exportStems")}
                      {!stemsExport.enabled && stemsExport.reason && (
                        <span className="sr-only"> — {stemsExport.reason}</span>
                      )}
                    </button>
                  )}
                </div>
                {current.watermarked && (
                  <p
                    className="mt-2 text-xs text-zinc-500 remix-watermark-disclosure"
                    role="note"
                  >
                    {t(WATERMARK_DISCLOSURE)}{" "}
                    <a className="underline" href={WATERMARK_DISCLOSURE_HREF}>
                      {t(WATERMARK_DISCLOSURE_LINK_LABEL)}
                    </a>
                  </p>
                )}
                {stemsExport && !stemsExport.enabled && stemsExport.reason && (
                  <p className="mt-2 text-xs text-zinc-500 remix-stems-export-reason">
                    {stemsExport.reason}
                  </p>
                )}
                {!publish.enabled && publish.reason && (
                  <p className="mt-2 text-xs text-zinc-500 remix-publish-reason">
                    {publish.reason}
                  </p>
                )}
              </div>
            )
          }
        />
      ) : (
        <p className="rounded-md border border-dashed border-zinc-700 p-4 text-sm text-zinc-500 remix-draft-empty">
          {emptyHint}
        </p>
      )}

      {versions.length > 0 && (
        <div className="mt-5 remix-draft-versions">
          <div className="text-xs text-zinc-500 mb-2">{t("drafts.previous")}</div>
          <ul className="space-y-1.5">
            {versions.map((version) => {
              const cost = formatDraftCost(version.costUsd);
              const when = formatCompletedAt(version.completedAt, now, t);
              return (
                <li
                  key={version.jobId}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 remix-draft-version"
                >
                  <span className="min-w-0 max-w-[14rem] truncate text-xs text-zinc-300">
                    {version.label}
                  </span>
                  {(version.provenance || cost || when) && (
                    <span className="flex shrink-0 flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                      <ProvenanceChip grounding={version.provenance} />
                      {cost && <span>{cost}</span>}
                      {when && <span>{when}</span>}
                    </span>
                  )}
                  <div className="min-w-16 flex-1">
                    <MiniWaveform
                      peaks={version.peaks}
                      className="h-6 remix-draft-version-waveform"
                    />
                  </div>
                  <button
                    type="button"
                    className="ui-btn ui-btn-ghost ui-btn-sm shrink-0 remix-draft-version-btn"
                    aria-label={t("drafts.versionAria", { isPlaying: (version.playing) ? "yes" : "no", label: version.label })}
                    aria-busy={version.loading || undefined}
                    onClick={() => onPlayVersion(version.jobId)}
                  >
                    {playLabel(version, t)}
                  </button>
                  {onRequestDeleteVersion && !published && (
                    <button
                      type="button"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-transparent text-zinc-500 hover:bg-red-500/10 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 remix-draft-version-delete"
                      aria-label={deleteVersionLabel(version, t, now)}
                      title={t("drafts.deleteTitle")}
                      onClick={() => onRequestDeleteVersion(version.jobId)}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        className="h-3.5 w-3.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9M6.8 7v4.5M9.2 7v4.5" />
                      </svg>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  checkPunchlineEligibility,
  createPunchlineDraft,
  listMyPunchlineTrackDrops,
  type PunchlineDrop,
  type PunchlineEligibility,
  type Track,
} from "../../lib/api";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { PunchlineDropBuilder } from "./PunchlineDropBuilder";
import {
  DROP_KIND_LABEL,
  newestDraft,
  publishedDrops,
  selectPunchlineView,
} from "./punchlineDropHelpers";
import {
  availableMomentSources,
  clipBoundsForLayer,
  isMissingSourceReason,
  momentSourceOptions,
  tracksWithMomentSource,
} from "./punchlineSourceHelpers";
import "../../styles/punchline.css";

/**
 * Tracks with a pickable source (any stem or the full mix, #1476) are the only
 * ones a drop can be built from.
 */
export const tracksWithSourceForMoments = tracksWithMomentSource;
/** @deprecated Pre-#1476 name; any source layer now qualifies. */
export const tracksWithVocalsStem = tracksWithMomentSource;

export interface PunchlineDropsPanelProps {
  releaseId: string;
  tracks: Track[];
}

export function PunchlineDropsPanel({
  releaseId,
  tracks,
}: PunchlineDropsPanelProps) {
  const tDrops = useTranslations("Drops");
  const { token } = useAuth();
  const { addToast } = useToast();

  const vocalsTracks = useMemo(() => tracksWithMomentSource(tracks), [tracks]);

  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(
    vocalsTracks.length === 1 ? vocalsTracks[0].id : null,
  );
  const [eligibility, setEligibility] = useState<PunchlineEligibility | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [myDrops, setMyDrops] = useState<PunchlineDrop[]>([]);
  const [activeDraft, setActiveDraft] = useState<PunchlineDrop | null>(null);
  const [creating, setCreating] = useState(false);

  const selectedTrack = useMemo(
    () => vocalsTracks.find((t) => t.id === selectedTrackId) ?? null,
    [vocalsTracks, selectedTrackId],
  );
  // Sources the server reports as allowed + processed, with their bounds.
  const sources = useMemo(() => {
    if (!selectedTrack || !eligibility) return [];
    return availableMomentSources(
      momentSourceOptions(selectedTrack),
      eligibility,
    )
      .filter((option) => (option.durationSeconds ?? 0) > 0)
      .map((option) => ({
        ...option,
        durationSeconds: option.durationSeconds as number,
        bounds: clipBoundsForLayer(eligibility, option.layer),
      }));
  }, [selectedTrack, eligibility]);

  useEffect(() => {
    if (!selectedTrackId && vocalsTracks.length === 1) {
      setSelectedTrackId(vocalsTracks[0].id);
    }
  }, [vocalsTracks, selectedTrackId]);

  const loadEligibility = useCallback(
    async (trackId: string) => {
      if (!token) return;
      setLoading(true);
      setError(null);
      setEligibility(null);
      setActiveDraft(null);
      setMyDrops([]);
      try {
        const result = await checkPunchlineEligibility(trackId, token);
        setEligibility(result);
        if (result.eligible) {
          try {
            const drops = await listMyPunchlineTrackDrops(trackId, token);
            setMyDrops(drops.items);
          } catch (dropsErr) {
            console.error(dropsErr);
            // Non-fatal: overview still lets the artist start a new drop.
          }
        }
      } catch (err) {
        console.error(err);
        setError(
          tDrops("panel.checkFailed"),
        );
      } finally {
        setLoading(false);
      }
    },
    [token, tDrops],
  );

  useEffect(() => {
    if (selectedTrackId) {
      loadEligibility(selectedTrackId);
    }
  }, [selectedTrackId, loadEligibility]);

  const onDropChange = useCallback((drop: PunchlineDrop) => {
    setActiveDraft(drop);
    setMyDrops((prev) => {
      const without = prev.filter((d) => d.id !== drop.id);
      return [drop, ...without];
    });
  }, []);

  const createDrop = useCallback(async () => {
    if (!token || !selectedTrackId) return;
    setCreating(true);
    try {
      const draft = await createPunchlineDraft(
        { trackId: selectedTrackId },
        token,
      );
      setActiveDraft(draft);
      setMyDrops((prev) => [draft, ...prev]);
    } catch (err) {
      addToast({
        type: "error",
        title: tDrops("panel.startFailed"),
        message:
          err instanceof Error
            ? err.message.replace(/^API \d+:\s*/, "")
            : tDrops("panel.tryAgainBody"),
      });
    } finally {
      setCreating(false);
    }
  }, [token, selectedTrackId, addToast, tDrops]);

  if (vocalsTracks.length === 0) {
    return null;
  }

  const view = selectPunchlineView({
    selectedTrackId,
    activeDraft,
    loading,
    error: error !== null,
    eligible: eligibility ? eligibility.eligible : null,
  });

  const resumeDraft = newestDraft(myDrops);
  const published = publishedDrops(myDrops);
  const stemLengthReady = sources.length > 0;

  return (
    <section
      id="punchline-drops-panel"
      className="punchline-panel glass-panel"
      data-release-id={releaseId}
    >
      <div className="punchline-panel-header">
        <h3>
          {tDrops("collect.eyebrow")}{" "}
          <span className="punchline-kind-chip">{DROP_KIND_LABEL}</span>
        </h3>
        <p>
          {tDrops("panel.lead")}
        </p>
      </div>

      {vocalsTracks.length > 1 && !activeDraft && (
        <div className="punchline-track-select">
          <label htmlFor="punchline-track">{tDrops("panel.track")}</label>
          <select
            id="punchline-track"
            value={selectedTrackId ?? ""}
            onChange={(e) => setSelectedTrackId(e.target.value || null)}
          >
            <option value="" disabled>
              {tDrops("panel.choose")}
            </option>
            {vocalsTracks.map((track) => (
              <option key={track.id} value={track.id}>
                {track.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {view === "select-track" && (
        <p className="punchline-hint">
          {tDrops("panel.select")}
        </p>
      )}

      {view === "loading" && (
        <p className="punchline-hint">{tDrops("panel.checking")}</p>
      )}

      {view === "error" && (
        <div className="punchline-error-state">
          <p className="punchline-error">{error}</p>
          <button
            type="button"
            className="punchline-retry-btn"
            onClick={() => selectedTrackId && loadEligibility(selectedTrackId)}
          >
            {tDrops("panel.tryAgain")}
          </button>
        </div>
      )}

      {view === "ineligible" && eligibility && (
        <div className="punchline-not-eligible">
          <p className="punchline-not-eligible-title">
            {tDrops("panel.cant")}
          </p>
          <ul className="punchline-reasons">
            {eligibility.reasons.map((reason) => (
              <li
                key={reason.code}
                data-missing-source={
                  isMissingSourceReason(reason.code) ? "true" : undefined
                }
              >
                {reason.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {view === "overview" && eligibility && (
        <div className="punchline-overview">
          <p className="punchline-rights-summary">
            <span className="punchline-rights-label">
              {eligibility.rightsLabel}
            </span>{" "}
            {eligibility.rightsSummary}
          </p>

          {published.length > 0 && (
            <div className="punchline-overview-published">
              <h5>{tDrops("panel.published")}</h5>
              <ul className="punchline-moment-list">
                {published.map((drop) => (
                  <li key={drop.id} className="punchline-moment-row">
                    <div className="punchline-moment-row-main">
                      <span className="punchline-moment-row-title">
                        {drop.title || tDrops("punchlineDrop")}
                      </span>
                      <span className="punchline-moment-row-lyric">
                        {tDrops("panel.momentCount", { count: drop.moments.length })}
                      </span>
                    </div>
                    <div className="punchline-moment-row-actions">
                      <button
                        type="button"
                        className="punchline-link-btn"
                        onClick={() => setActiveDraft(drop)}
                      >
                        {tDrops("panel.view")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!stemLengthReady ? (
            <p className="punchline-hint">
              {tDrops("panel.noLength")}
            </p>
          ) : (
            <div className="punchline-overview-cta">
              {resumeDraft ? (
                <>
                  <button
                    type="button"
                    className="punchline-btn-primary"
                    onClick={() => setActiveDraft(resumeDraft)}
                  >
                    {tDrops("panel.resume")}
                  </button>
                  <button
                    type="button"
                    className="punchline-btn-secondary"
                    onClick={createDrop}
                    disabled={creating}
                    aria-disabled={creating}
                  >
                    {creating ? tDrops("panel.starting") : tDrops("panel.another")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="punchline-btn-primary"
                  onClick={createDrop}
                  disabled={creating}
                  aria-disabled={creating}
                >
                  {creating ? tDrops("panel.starting") : tDrops("panel.create")}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {view === "builder" &&
        activeDraft &&
        token &&
        stemLengthReady && (
          <PunchlineDropBuilder
            token={token}
            drop={activeDraft}
            sources={sources}
            defaultMomentKind={eligibility?.defaultMomentKind}
            onDropChange={onDropChange}
            onExit={() => setActiveDraft(null)}
            addToast={addToast}
          />
        )}

      {view === "builder" &&
        activeDraft &&
        !stemLengthReady && (
          <div className="punchline-builder">
            <p className="punchline-hint">
              {tDrops("panel.cantEdit")}
            </p>
            <button
              type="button"
              className="punchline-btn-secondary"
              onClick={() => setActiveDraft(null)}
            >
              {tDrops("back")}
            </button>
          </div>
        )}
    </section>
  );
}

export default PunchlineDropsPanel;

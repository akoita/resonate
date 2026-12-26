"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useKnownText } from "../../i18n/CatalogProvider";
import { PricingTemplates, PricingTemplate } from "./PricingTemplates";
import { PayoutSplitPreview } from "./PayoutSplitPreview";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { StemSourceBadge } from "../stem/StemSourceBadge";
import { resolveStemSource } from "../../lib/stemSource";
import { API_BASE, viewerAuthHeaders } from "../../lib/api";
import "../../styles/stem-pricing.css";

interface StemForPricing {
  id: string;
  type: string;
  /** Official and separated stems are priced separately (#1976). */
  source?: string | null;
  separationModel?: string | null;
}

interface TrackWithStems {
  trackId: string;
  trackTitle: string;
  stems: StemForPricing[];
}

interface StemPricingState {
  basePlayPriceUsd: number;
  remixLicenseUsd: number;
  commercialLicenseUsd: number;
  floorUsd: number;
  ceilingUsd: number;
  listingDurationDays: number | null;
}

const DURATION_OPTIONS = [
  { labelKey: "days7" as const, value: 7 },
  { labelKey: "days30" as const, value: 30 },
  { labelKey: "days90" as const, value: 90 },
  { labelKey: "permanent" as const, value: 0 },
];

const DEFAULT_PRICING: StemPricingState = {
  basePlayPriceUsd: 0.05,
  remixLicenseUsd: 5.0,
  commercialLicenseUsd: 25.0,
  floorUsd: 0.01,
  ceilingUsd: 50.0,
  listingDurationDays: null,
};

interface StemPricingPanelProps {
  releaseId: string;
  tracks: TrackWithStems[];
}

export function StemPricingPanel({ releaseId, tracks }: StemPricingPanelProps) {
  const tStemPricing = useTranslations("StemPricing");
  const tLabels = useTranslations("Labels");
  const say = useKnownText();
  const { token } = useAuth();
  const { addToast } = useToast();

  const [templates, setTemplates] = useState<PricingTemplate[]>([]);
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [stemPricing, setStemPricing] = useState<Record<string, StemPricingState>>({});
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [expandedTracks, setExpandedTracks] = useState<Set<string>>(() =>
    new Set(tracks.length === 1 ? [tracks[0].trackId] : [])
  );

  const allStems = tracks.flatMap((t) => t.stems);

  // Fetch templates
  useEffect(() => {
    fetch(`${API_BASE}/api/stem-pricing/templates`)
      .then((r) => r.json())
      .then(setTemplates)
      .catch(console.error);
  }, []);

  // Stable key for stem IDs — prevents infinite re-fetch when parent
  // passes a new `tracks` array reference with the same data.
  const stemIdsKey = allStems.map((s) => s.id).join(",");

  // Fetch per-stem pricing
  useEffect(() => {
    if (!stemIdsKey) return;
    const ids = stemIdsKey.split(",");
    const fetchAll = async () => {
      const result: Record<string, StemPricingState> = {};
      for (const id of ids) {
        try {
          const r = await fetch(`${API_BASE}/api/stem-pricing/${id}`, { headers: viewerAuthHeaders() });
          const data = await r.json();
          result[id] = {
            basePlayPriceUsd: data.basePlayPriceUsd ?? DEFAULT_PRICING.basePlayPriceUsd,
            remixLicenseUsd: data.remixLicenseUsd ?? DEFAULT_PRICING.remixLicenseUsd,
            commercialLicenseUsd: data.commercialLicenseUsd ?? DEFAULT_PRICING.commercialLicenseUsd,
            floorUsd: data.floorUsd ?? DEFAULT_PRICING.floorUsd,
            ceilingUsd: data.ceilingUsd ?? DEFAULT_PRICING.ceilingUsd,
            listingDurationDays: data.listingDurationDays ?? null,
          };
        } catch {
          result[id] = { ...DEFAULT_PRICING };
        }
      }
      setStemPricing(result);
    };
    fetchAll();
  }, [stemIdsKey]);

  const updateStem = useCallback(
    (stemId: string, patch: Partial<StemPricingState>) => {
      setStemPricing((prev) => ({
        ...prev,
        [stemId]: { ...(prev[stemId] || DEFAULT_PRICING), ...patch },
      }));
      setDirty(true);
      setActiveTemplateId(null);
    },
    [],
  );

  // Apply template to a specific track's stems
  const applyTemplateToTrack = useCallback(
    (template: PricingTemplate, trackStems: StemForPricing[]) => {
      setStemPricing((prev) => {
        const next = { ...prev };
        for (const stem of trackStems) {
          next[stem.id] = {
            ...(next[stem.id] || DEFAULT_PRICING),
            ...template.pricing,
          };
        }
        return next;
      });
      setDirty(true);
    },
    [],
  );

  // Apply template to ALL tracks
  const applyTemplate = useCallback(
    (template: PricingTemplate) => {
      setActiveTemplateId(template.id);
      setStemPricing((prev) => {
        const next = { ...prev };
        for (const stem of allStems) {
          next[stem.id] = {
            ...(next[stem.id] || DEFAULT_PRICING),
            ...template.pricing,
          };
        }
        return next;
      });
      setDirty(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tracks],
  );

  const saveAll = useCallback(async () => {
    if (!token) return;
    setSaving(true);
    try {
      // Build per-stem pricing map
      const pricingMap: Record<string, StemPricingState> = {};
      for (const stem of allStems) {
        pricingMap[stem.id] = stemPricing[stem.id] || DEFAULT_PRICING;
      }

      // Try batch-upsert first, fall back to per-stem PUT
      let success = false;
      try {
        const res = await fetch(`${API_BASE}/api/stem-pricing/batch-upsert`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ releaseId, pricingMap }),
        });
        if (res.ok) {
          success = true;
          const data = await res.json();
          addToast({
            type: "success",
            title: tStemPricing("saved"),
            message: tStemPricing("savedBody", { count: data.updated }),
          });
        }
      } catch {
        // batch-upsert not available, fall through
      }

      if (!success) {
        // Fallback: individual per-stem PUT calls
        const results = await Promise.all(
          Object.entries(pricingMap).map(([stemId, dto]) =>
            fetch(`${API_BASE}/api/stem-pricing/${stemId}`, {
              method: "PUT",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify(dto),
            }),
          ),
        );
        const allOk = results.every((r) => r.ok);
        if (!allOk) throw new Error(tStemPricing("someFailed"));
        addToast({
          type: "success",
          title: tStemPricing("saved"),
          message: tStemPricing("savedBody", { count: results.length }),
        });
      }

      setDirty(false);
    } catch (err) {
      console.error(err);
      addToast({
        type: "error",
        title: tStemPricing("saveFailed"),
        message: tStemPricing("saveFailedBody"),
      });
    } finally {
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, stemPricing, tracks, releaseId, addToast, tStemPricing]);

  const toggleTrack = useCallback((trackId: string) => {
    setExpandedTracks((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  }, []);

  // Use the first stem's pricing for global preview
  const previewPricing = stemPricing[allStems[0]?.id] || DEFAULT_PRICING;

  return (
    <section className="stem-pricing-section">
      <div className="stem-pricing-header">
        <h3>{tStemPricing("title")}</h3>
        <p>{tStemPricing("lead")}</p>
      </div>

      {/* Quick Templates — applies to ALL tracks */}
      <PricingTemplates
        templates={templates}
        activeTemplateId={activeTemplateId}
        onApply={applyTemplate}
      />

      {/* Per-track accordion */}
      <div className="stem-pricing-tracks">
        {tracks.map((track) => {
          const isExpanded = expandedTracks.has(track.trackId);
          const bodyId = `stem-pricing-body-${track.trackId}`;

          return (
            <div
              key={track.trackId}
              className={`stem-pricing-track-group ${isExpanded ? "expanded" : ""}`}
            >
              <button
                type="button"
                className="stem-pricing-track-header"
                aria-expanded={isExpanded}
                aria-controls={bodyId}
                onClick={() => toggleTrack(track.trackId)}
              >
                <span className="stem-pricing-track-left">
                  <span className="stem-pricing-chevron" aria-hidden="true" />
                  <span className="stem-pricing-track-title">
                    {track.trackTitle}
                  </span>
                </span>
                <span className="stem-pricing-track-count">
                  {tLabels("count.stems", { count: track.stems.length })}
                </span>
              </button>

              {isExpanded && (
                <div className="stem-pricing-track-body" id={bodyId}>
                  {/* Per-track template quick-apply */}
                  {tracks.length > 1 && templates.length > 0 && (
                    <div className="stem-pricing-track-templates">
                      <span className="track-template-label">{tStemPricing("template")}</span>
                      {templates.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className="track-template-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            applyTemplateToTrack(t, track.stems);
                          }}
                        >
                          {say(t.name)}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="stem-pricing-grid">
                    {/* Shown once on a wide panel; each field keeps its own label for assistive tech. */}
                    <div className="stem-pricing-columns" aria-hidden="true">
                      <span>{tStemPricing("stem")}</span>
                      <span>{tStemPricing("perPlay")}</span>
                      <span>{tStemPricing("remix")}</span>
                      <span>{tStemPricing("commercial")}</span>
                    </div>

                    {track.stems.map((stem) => {
                      const p = stemPricing[stem.id] || DEFAULT_PRICING;
                      const stemName = stem.type.charAt(0).toUpperCase() + stem.type.slice(1);
                      const fieldId = (field: string) => `stem-price-${stem.id}-${field}`;
                      const sliderFill = `${Math.min(100, Math.max(0, p.basePlayPriceUsd * 100))}%`;

                      return (
                        <div
                          key={stem.id}
                          className="stem-pricing-row"
                          role="group"
                          aria-label={stemName}
                        >
                          <div className="stem-label">
                            <span className="stem-label-name">{stemName}</span>
                            <StemSourceBadge
                              source={resolveStemSource(stem)}
                              separationModel={stem.separationModel}
                            />
                          </div>

                          <div className="pricing-control pricing-control--slider">
                            <label htmlFor={fieldId("play")}>{tStemPricing("perPlay")}</label>
                            <div className="pricing-control-inputs">
                              <span className="price-field">
                                <span className="price-field-unit" aria-hidden="true">$</span>
                                <input
                                  id={fieldId("play")}
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  max={5}
                                  step={0.01}
                                  value={p.basePlayPriceUsd}
                                  onChange={(e) =>
                                    updateStem(stem.id, {
                                      basePlayPriceUsd: parseFloat(e.target.value) || 0,
                                    })
                                  }
                                />
                              </span>
                              <input
                                type="range"
                                aria-label={tStemPricing("perPlay")}
                                min={0}
                                max={1}
                                step={0.01}
                                value={p.basePlayPriceUsd}
                                style={{ "--fill": sliderFill } as React.CSSProperties}
                                onChange={(e) =>
                                  updateStem(stem.id, {
                                    basePlayPriceUsd: parseFloat(e.target.value),
                                  })
                                }
                              />
                            </div>
                          </div>

                          <div className="pricing-control">
                            <label htmlFor={fieldId("remix")}>{tStemPricing("remix")}</label>
                            <span className="price-field">
                              <span className="price-field-unit" aria-hidden="true">$</span>
                              <input
                                id={fieldId("remix")}
                                type="number"
                                inputMode="decimal"
                                min={0}
                                max={500}
                                step={1}
                                value={p.remixLicenseUsd}
                                onChange={(e) =>
                                  updateStem(stem.id, {
                                    remixLicenseUsd: parseFloat(e.target.value) || 0,
                                  })
                                }
                              />
                            </span>
                          </div>

                          <div className="pricing-control">
                            <label htmlFor={fieldId("commercial")}>{tStemPricing("commercial")}</label>
                            <span className="price-field">
                              <span className="price-field-unit" aria-hidden="true">$</span>
                              <input
                                id={fieldId("commercial")}
                                type="number"
                                inputMode="decimal"
                                min={0}
                                max={5000}
                                step={5}
                                value={p.commercialLicenseUsd}
                                onChange={(e) =>
                                  updateStem(stem.id, {
                                    commercialLicenseUsd: parseFloat(e.target.value) || 0,
                                  })
                                }
                              />
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Listing Duration */}
      <div className="duration-control-wrapper">
        <div className="pricing-control">
          <label htmlFor="stem-pricing-duration">{tStemPricing("duration")}</label>
          <select
            id="stem-pricing-duration"
            value={previewPricing.listingDurationDays ?? 0}
            onChange={(e) => {
              const val = parseInt(e.target.value);
              const days = val === 0 ? null : val;
              for (const stem of allStems) {
                updateStem(stem.id, { listingDurationDays: days });
              }
            }}
          >
            {DURATION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{tStemPricing(opt.labelKey)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Payout Split Preview */}
      <PayoutSplitPreview
        prices={{
          personal: previewPricing.basePlayPriceUsd,
          remix: previewPricing.remixLicenseUsd,
          commercial: previewPricing.commercialLicenseUsd,
        }}
      />

      {/* Save */}
      <div className="pricing-save-bar">
        <button
          type="button"
          className="btn-save-pricing"
          disabled={!dirty || saving}
          onClick={saveAll}
        >
          {saving ? tStemPricing("saving") : tStemPricing("save")}
        </button>
      </div>
    </section>
  );
}

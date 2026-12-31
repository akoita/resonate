"use client";

import { useState, useCallback, useEffect, useMemo, useRef, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import AuthGate from "../../components/auth/AuthGate";
import { useAuth } from "../../components/auth/AuthProvider";
import { useGeneration } from "../../hooks/useGeneration";
import {
  getArtistMe,
  getReleaseArtworkUrl,
  getReleaseTrackStreamUrl,
  saveLibraryTrackAPI,
  getGenerationAnalytics,
  GenerationAnalytics,
  publishAiGeneration,
  retryRelease,
  waitForReleaseAvailability,
  requestGenerationCredits,
  getCreditsBalance,
  GenerationCreditBalance,
  quoteGeneration,
  getGenerationVersions,
  type GenerationQuoteResponse,
  type GenerationVersionRecord,
  type SupportedGenerationDuration,
} from "../../lib/api";
import { AICreationPublishModal, PublishMetadata } from "../../components/create/AICreationPublishModal";
import { CreditBalanceMeter } from "../../components/credits/CreditBalanceMeter";
import { DuplicatePublishWarningModal } from "../../components/create/DuplicatePublishWarningModal";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { useToast } from "../../components/ui/Toast";
import "../../styles/create.css";
import { activeLocale } from "../../i18n/format";

const STYLE_PRESETS = [
  { label: "Lo-fi Chill", prompt: "Lo-fi chill beat, relaxed, warm vinyl crackle" },
  { label: "Afrobeat", prompt: "Afrobeat groove, percussive, highlife guitars, 110 BPM" },
  { label: "Ambient", prompt: "Ambient drone, ethereal pads, slow evolving textures" },
  { label: "Funk", prompt: "Funky bass-heavy beat, analog synths, groovy and warm" },
  { label: "Jazz", prompt: "Smooth jazz lounge, mellow saxophone, brushed drums" },
  { label: "Trap", prompt: "Hard trap beat, 808s, hi-hat rolls, dark atmosphere, 140 BPM" },
  { label: "Cinematic", prompt: "Cinematic orchestral score, sweeping strings, epic brass" },
];

const DURATION_OPTIONS: ReadonlyArray<{ value: SupportedGenerationDuration; label: string }> = [
  { value: 30, label: "30s" },
  { value: 60, label: "1 min" },
  { value: 120, label: "2 min" },
  { value: 180, label: "3 min" },
  { value: 240, label: "4 min" },
  { value: 300, label: "5 min" },
];

function formatUsdCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)} (${cents}¢)`;
}

function formatProviderLabel(provider?: string): string {
  if (provider === "lyria-4") return "Lyria 4";
  if (provider === "lyria-3-pro-preview") return "Lyria 3 Pro";
  if (provider === "lyria-002") return "Lyria 2";
  return provider || "Lyria 4";
}

export default function CreatePageContent() {
  const t = useTranslations("Create");
  const { token, status } = useAuth();
  const router = useRouter();
  const { addToast } = useToast();
  const [artistId, setArtistId] = useState<string | null>(null);
  /** Published as a credit, so only ever the artist name: a listener's own name may be private. */
  const [artistDisplayName, setArtistDisplayName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [durationSeconds, setDurationSeconds] = useState<SupportedGenerationDuration>(30);
  const [activeStyles, setActiveStyles] = useState<Set<string>>(new Set());
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [noVocals, setNoVocals] = useState(false);
  const [noDrums, setNoDrums] = useState(false);
  const [customExclude, setCustomExclude] = useState("");
  const [analytics, setAnalytics] = useState<GenerationAnalytics>({
    totalGenerations: 0,
    totalCost: 0,
    rateLimit: { remaining: 50, limit: 50, resetsAt: null },
  });
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [isDuplicateWarningOpen, setIsDuplicateWarningOpen] = useState(false);
  const [isReplaceConfirmOpen, setIsReplaceConfirmOpen] = useState(false);
  const [publishActionQueue, setPublishActionQueue] = useState<'library' | 'demucs' | null>(null);
  const [hasPublished, setHasPublished] = useState(false);
  const [credits, setCredits] = useState<GenerationCreditBalance | null>(null);
  const [creditRequestState, setCreditRequestState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [initialQuote, setInitialQuote] = useState<GenerationQuoteResponse | null>(null);
  const [versions, setVersions] = useState<GenerationVersionRecord[]>([]);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [selectedSection, setSelectedSection] = useState<string>("");
  const [editInstruction, setEditInstruction] = useState<string>("");
  const [editQuote, setEditQuote] = useState<GenerationQuoteResponse | null>(null);
  const [showRawPlan, setShowRawPlan] = useState(false);

  const { state, result, error, startGeneration, reset, restoreState } = useGeneration(token, artistId);

  // The out-of-credits (402) failure carries the backend's "generation credits"
  // message; surface an operator-request action only for that case.
  const isCreditsError = !!error && /generation credits/i.test(error);

  const handleRequestCredits = useCallback(async () => {
    if (!token || creditRequestState !== 'idle') return;
    setCreditRequestState('sending');
    try {
      await requestGenerationCredits(token);
      setCreditRequestState('sent');
      addToast({ type: 'success', title: t("credits.notified"), message: t("credits.soon") });
    } catch {
      setCreditRequestState('idle');
      addToast({ type: 'error', title: t("credits.failed"), message: t("credits.failedBody") });
    }
  }, [token, creditRequestState, addToast, t]);

  // Restore session state on mount
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("resonate_ai_session");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.prompt) setPrompt(parsed.prompt);
        if (parsed.durationSeconds && DURATION_OPTIONS.some((option) => option.value === parsed.durationSeconds)) {
          setDurationSeconds(parsed.durationSeconds);
        }
        if (parsed.hasPublished) setHasPublished(parsed.hasPublished);
        if (parsed.activeTrackId) setActiveTrackId(parsed.activeTrackId);
        if (parsed.state && parsed.result) {
          restoreState(parsed.state, parsed.result);
        }
      }
    } catch { /* ignore parse errors */ }
  }, [restoreState]);

  // Guard: skip idle-cleanup on initial mount so the restore effect can read sessionStorage first
  const hasMountedRef = useRef(false);

  // Save session state when it changes
  useEffect(() => {
    if (state === "complete" && result) {
      hasMountedRef.current = true;
      sessionStorage.setItem(
        "resonate_ai_session",
        JSON.stringify({ prompt, durationSeconds, state, result, hasPublished, activeTrackId }),
      );
    } else if (state === "idle" && hasMountedRef.current) {
      sessionStorage.removeItem("resonate_ai_session");
      setHasPublished(false);
      setVersions([]);
      setActiveTrackId(null);
      setSelectedSection("");
      setEditInstruction("");
      setEditQuote(null);
      setShowRawPlan(false);
    }
  }, [state, result, prompt, durationSeconds, hasPublished, activeTrackId]);

  // An artist's tracks go to their profile; a listener has none and needs none (#3000).
  useEffect(() => {
    if (token && status === "authenticated") {
      getArtistMe(token).then((artist) => {
        if (artist) {
          setArtistId(artist.id);
          setArtistDisplayName(artist.displayName || "");
        }
      }).catch(() => { /* ignore */ });
      getGenerationAnalytics(token)
        .then(setAnalytics)
        .catch(() => { /* ignore */ });
      getCreditsBalance(token)
        .then(setCredits)
        .catch(() => { /* ignore */ });
    }
  }, [token, status]);

  // Live pre-generation quote whenever duration changes
  useEffect(() => {
    if (!token || status !== "authenticated") return;
    let cancelled = false;
    quoteGeneration(token, { durationSeconds })
      .then((quote) => {
        if (!cancelled) setInitialQuote(quote);
      })
      .catch(() => {
        if (!cancelled) setInitialQuote(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, status, durationSeconds, state]);

  // Refresh meters and version history each time a generation finishes
  useEffect(() => {
    if (state === "complete" && result && token) {
      setActiveTrackId(result.trackId);
      setSelectedSection("");
      setEditInstruction("");
      getGenerationAnalytics(token).then(setAnalytics).catch(() => { /* ignore */ });
      getCreditsBalance(token).then(setCredits).catch(() => { /* ignore */ });
      getGenerationVersions(token, result.trackId)
        .then((history) => {
          setVersions(history);
        })
        .catch(() => {
          setVersions([]);
        });
    }
  }, [state, result, token]);

  const activeVersion =
    versions.find((v) => v.trackId === activeTrackId) ??
    versions[versions.length - 1] ??
    null;
  const activeTrack = useMemo(
    () =>
      activeVersion
        ? { trackId: activeVersion.trackId, releaseId: activeVersion.releaseId }
        : result,
    [activeVersion, result],
  );
  const activeSongPlan = activeVersion?.songPlan ?? result?.songPlan ?? null;
  const activeProvider = activeVersion?.provider ?? result?.provider ?? initialQuote?.provider;

  // Live explicit quote for iterative edit turns
  useEffect(() => {
    if (!token || status !== "authenticated" || state !== "complete" || !activeTrack?.trackId) {
      setEditQuote(null);
      return;
    }
    let cancelled = false;
    const rawDuration = activeVersion?.durationSeconds ?? result?.durationSeconds ?? durationSeconds;
    const quoteDuration = (DURATION_OPTIONS.some((opt) => opt.value === rawDuration)
      ? rawDuration
      : durationSeconds) as SupportedGenerationDuration;

    quoteGeneration(token, {
      durationSeconds: quoteDuration,
      parentTrackId: activeTrack.trackId,
      targetSection: selectedSection || undefined,
      editInstruction: editInstruction.trim() || undefined,
    })
      .then((quote) => {
        if (!cancelled) setEditQuote(quote);
      })
      .catch(() => {
        if (!cancelled) setEditQuote(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    token,
    status,
    state,
    activeTrack?.trackId,
    activeVersion?.durationSeconds,
    result?.durationSeconds,
    durationSeconds,
    selectedSection,
    editInstruction,
  ]);

  const toggleStyle = useCallback((preset: typeof STYLE_PRESETS[0]) => {
    setActiveStyles((prev) => {
      const next = new Set(prev);
      if (next.has(preset.label)) {
        next.delete(preset.label);
        setPrompt((p) => p.replace(preset.prompt, "").replace(/,\s*,/g, ",").replace(/^,\s*|,\s*$/g, "").trim());
      } else {
        next.add(preset.label);
        setPrompt((p) => (p ? `${p}, ${preset.prompt}` : preset.prompt));
      }
      return next;
    });
  }, []);

  const buildNegativePrompt = useCallback(() => {
    const parts: string[] = [];
    if (noVocals) parts.push("no vocals");
    if (noDrums) parts.push("no drums");
    if (customExclude.trim()) parts.push(customExclude.trim());
    return parts.length > 0 ? parts.join(", ") : undefined;
  }, [noVocals, noDrums, customExclude]);

  const startFreshGeneration = useCallback(async (options?: { seed?: number }) => {
    if (!prompt.trim()) return;
    setHasPublished(false);
    await startGeneration(prompt.trim(), {
      negativePrompt: buildNegativePrompt(),
      seed: options?.seed,
      durationSeconds,
    });
  }, [prompt, startGeneration, buildNegativePrompt, durationSeconds]);

  const hasUnpublishedGeneratedTrack = state === "complete" && Boolean(result) && !hasPublished;

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim()) return;
    if (hasUnpublishedGeneratedTrack) {
      setIsReplaceConfirmOpen(true);
      return;
    }
    await startFreshGeneration();
  }, [prompt, hasUnpublishedGeneratedTrack, startFreshGeneration]);

  const handleFormSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void handleGenerate();
  }, [handleGenerate]);

  const handleReplaceConfirm = useCallback(async () => {
    setIsReplaceConfirmOpen(false);
    reset();
    await startFreshGeneration();
  }, [reset, startFreshGeneration]);

  const handleRegenerate = useCallback(async () => {
    reset();
    await startFreshGeneration({ seed: Math.floor(Math.random() * 2147483647) });
  }, [startFreshGeneration, reset]);

  const handleApplyEdit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeTrack?.trackId || !editInstruction.trim()) return;
    setHasPublished(false);
    const editDuration = (
      DURATION_OPTIONS.some((opt) => opt.value === (activeVersion?.durationSeconds ?? result?.durationSeconds))
        ? (activeVersion?.durationSeconds ?? result?.durationSeconds)
        : durationSeconds
    ) as SupportedGenerationDuration;
    const basePrompt = activeVersion?.prompt || prompt.trim() || editInstruction.trim();
    await startGeneration(basePrompt, {
      negativePrompt: buildNegativePrompt(),
      durationSeconds: editDuration,
      parentTrackId: activeTrack.trackId,
      editInstruction: editInstruction.trim(),
      targetSection: selectedSection || undefined,
    });
  }, [
    activeTrack?.trackId,
    activeVersion?.durationSeconds,
    activeVersion?.prompt,
    result?.durationSeconds,
    durationSeconds,
    prompt,
    editInstruction,
    selectedSection,
    buildNegativePrompt,
    startGeneration,
  ]);

  const handleSendToDemucs = useCallback(() => {
    setPublishActionQueue("demucs");
    if (hasPublished) {
      setIsDuplicateWarningOpen(true);
      return;
    }
    setIsPublishModalOpen(true);
  }, [hasPublished]);

  const handleSaveToLibrary = useCallback(() => {
    setPublishActionQueue("library");
    if (hasPublished) {
      setIsDuplicateWarningOpen(true);
      return;
    }
    setIsPublishModalOpen(true);
  }, [hasPublished]);

  const handleDuplicateWarningConfirm = useCallback(() => {
    setIsDuplicateWarningOpen(false);
    setIsPublishModalOpen(true);
  }, []);

  const handlePublishConfirm = useCallback(async (metadata: PublishMetadata) => {
    if (!activeTrack?.trackId || !token || !publishActionQueue) return;
    try {
      const formData = new FormData();
      formData.append("title", metadata.title);
      formData.append("artist", metadata.artist);
      if (metadata.remixedBy) formData.append("featuredArtists", metadata.remixedBy);
      if (metadata.genre) formData.append("genre", metadata.genre);
      if (metadata.label) formData.append("label", metadata.label);
      if (metadata.releaseDate) formData.append("releaseDate", metadata.releaseDate);
      if (metadata.artworkBlob) formData.append("artworkBlob", metadata.artworkBlob, "cover.png");

      const publishResult = await publishAiGeneration(token, activeTrack.trackId, formData);
      const targetReleaseId = publishResult?.releaseId ?? activeTrack.releaseId;

      if (publishActionQueue === "library") {
        await saveLibraryTrackAPI(token, {
          id: activeTrack.trackId,
          source: "remote",
          title: metadata.title,
          artist: metadata.artist,
          album: metadata.title,
          albumArtist: metadata.artist,
          genre: metadata.genre,
          year: metadata.releaseDate ? parseInt(metadata.releaseDate.split("-")[0]) : undefined,
          catalogTrackId: activeTrack.trackId,
          remoteUrl: getReleaseTrackStreamUrl(targetReleaseId, activeTrack.trackId),
          remoteArtworkUrl: getReleaseArtworkUrl(targetReleaseId, {
            artworkRevision: publishResult.artworkRevision,
          }),
        });
      } else if (publishActionQueue === "demucs") {
        await retryRelease(token, targetReleaseId);
      }
      setHasPublished(true);
      addToast({
        type: "success",
        title: t("done.title", { action: publishActionQueue === "demucs" ? "demucs" : "published" }),
        message: t("done.view"),
        duration: 8000,
        onClick: async () => {
          try {
            await waitForReleaseAvailability(targetReleaseId, { token, timeoutMs: 4000 });
          } catch {
            // The release page can continue polling if the catalog write is still settling.
          }
          router.push(`/release/${targetReleaseId}?pending=1`);
        },
      });
    } catch (err) {
      console.error(err);
    } finally {
      setIsPublishModalOpen(false);
      setPublishActionQueue(null);
    }
  }, [activeTrack, token, publishActionQueue, addToast, router, t]);

  const getStreamUrl = useCallback(() => {
    if (!activeTrack) return "";
    return getReleaseTrackStreamUrl(activeTrack.releaseId, activeTrack.trackId);
  }, [activeTrack]);

  const handleDownload = useCallback(async () => {
    if (!activeTrack) return;
    try {
      const response = await fetch(getStreamUrl());
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const versionTag = activeVersion ? `-v${activeVersion.versionNumber}` : "";
      link.download = `${(prompt.trim().slice(0, 36) || "ai-track")}${versionTag}.wav`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      console.error("Download failed:", err);
    }
  }, [activeTrack, activeVersion, getStreamUrl, prompt]);

  const isGenerating = state !== "idle" && state !== "complete" && state !== "failed";

  const getProgressPercent = () => {
    switch (state) {
      case "submitting": return 5;
      case "queued": return 15;
      case "generating": return 50;
      case "storing": return 85;
      case "complete": return 100;
      default: return 0;
    }
  };

  return (
    <AuthGate title={t("signIn")}>
      <div className="create-page">
        <div className="create-header">
          <h1>{t("title")}</h1>
          <p>{t("lead")}</p>
          <p className="create-policy-note">
            {t("forFun")}
          </p>
        </div>

        <form className="create-card" onSubmit={handleFormSubmit} aria-label={t("formAria")}>
          {/* Prompt Input */}
          <label className="prompt-label" htmlFor="create-prompt-input">{t("what")}</label>
          <textarea
            id="create-prompt-input"
            name="prompt"
            className="prompt-textarea"
            placeholder={t("placeholder")}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={isGenerating}
            maxLength={1000}
            rows={4}
            required
          />

          <fieldset className="style-chips-section create-fieldset">
            <legend className="style-chips-label">{t("duration")}</legend>
            <div className="style-chips">
              {DURATION_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  className={`style-chip ${durationSeconds === option.value ? "active" : ""}`}
                  onClick={() => setDurationSeconds(option.value)}
                  disabled={isGenerating}
                  type="button"
                  aria-pressed={durationSeconds === option.value}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          {/* Style Presets */}
          <fieldset className="style-chips-section create-fieldset">
            <legend className="style-chips-label">{t("presets")}</legend>
            <div className="style-chips">
              {STYLE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  className={`style-chip ${activeStyles.has(preset.label) ? "active" : ""}`}
                  onClick={() => toggleStyle(preset)}
                  disabled={isGenerating}
                  type="button"
                  aria-pressed={activeStyles.has(preset.label)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </fieldset>

          {/* Advanced / Negative Prompt */}
          <button
            className={`advanced-toggle ${showAdvanced ? "open" : ""}`}
            onClick={() => setShowAdvanced(!showAdvanced)}
            type="button"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
            {t("advanced")}
          </button>

          {showAdvanced && (
            <div className="advanced-content">
              <div className="exclude-checkboxes">
                <label className="exclude-checkbox" htmlFor="create-exclude-vocals">
                  <input
                    id="create-exclude-vocals"
                    type="checkbox"
                    checked={noVocals}
                    onChange={(e) => setNoVocals(e.target.checked)}
                    disabled={isGenerating}
                  />
                  {t("noVocals")}
                </label>
                <label className="exclude-checkbox" htmlFor="create-exclude-drums">
                  <input
                    id="create-exclude-drums"
                    type="checkbox"
                    checked={noDrums}
                    onChange={(e) => setNoDrums(e.target.checked)}
                    disabled={isGenerating}
                  />
                  {t("noDrums")}
                </label>
              </div>
              <label className="style-chips-label" htmlFor="create-custom-exclude">{t("customExclusions")}</label>
              <input
                id="create-custom-exclude"
                className="negative-prompt-input"
                placeholder={t("exclusionsPlaceholder")}
                value={customExclude}
                onChange={(e) => setCustomExclude(e.target.value)}
                disabled={isGenerating}
              />
            </div>
          )}

          {/* Explicit Quote Summary */}
          {initialQuote && (
            <div className="create-quote-banner" aria-live="polite">
              <div className="create-quote-row">
                <span className="create-quote-label">{t("quote")}</span>
                <span className="create-quote-value">
                  {formatProviderLabel(initialQuote.provider)} · {DURATION_OPTIONS.find((o) => o.value === initialQuote.durationSeconds)?.label ?? `${initialQuote.durationSeconds}s`} ·{" "}
                  <strong>{formatUsdCents(initialQuote.costCents)}</strong>
                </span>
              </div>
              <p className="create-quote-note">
                {t("quoteNote", { isSufficientBalance: (!initialQuote.sufficientBalance) ? "yes" : "no" })}
              </p>
            </div>
          )}

          {/* Analytics Info Strip */}
          {analytics && (
            <div className="create-analytics-strip">
              {credits && (
                <>
                  <CreditBalanceMeter
                    variant="strip"
                    balance={credits}
                    onRequestCredits={handleRequestCredits}
                    requesting={creditRequestState === 'sending'}
                  />
                  <div className="create-analytics-divider" />
                </>
              )}
              <div className="create-analytics-item">
                <span className="create-analytics-label">{t("generations")}</span>
                <span className="create-analytics-value">{analytics.totalGenerations}</span>
              </div>
              <div className="create-analytics-divider" />
              <div className="create-analytics-item">
                <span className="create-analytics-label">{t("rateLimit")}</span>
                <span className={`create-analytics-value rate-status ${
                  analytics.rateLimit.remaining === 0 ? "exhausted" :
                  analytics.rateLimit.remaining <= 2 ? "low" : "ok"
                }`}>
                  {analytics.rateLimit.remaining}/{analytics.rateLimit.limit}
                </span>
              </div>
              {analytics.rateLimit.remaining === 0 && analytics.rateLimit.resetsAt && (
                <>
                  <div className="create-analytics-divider" />
                  <div className="create-analytics-item">
                    <span className="create-analytics-label">{t("resets")}</span>
                    <span className="create-analytics-value">{new Date(analytics.rateLimit.resetsAt).toLocaleTimeString(activeLocale())}</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Generate Button */}
          <button
            className="generate-btn"
            disabled={!prompt.trim() || isGenerating}
            type="submit"
          >
            {isGenerating ? t("generating") : t("generate")}
          </button>
        </form>

        {/* Progress */}
        {isGenerating && (
          <div className="progress-section" aria-live="polite">
            <div className="progress-phases">
              <div className={`progress-phase ${state === "submitting" || state === "queued" ? "active" : (["generating", "storing"].includes(state) ? "done" : "")}`}>
                <span className="progress-phase-dot" />
                {t("step.queuing")}
              </div>
              <div className={`progress-phase ${state === "generating" ? "active" : (state === "storing" ? "done" : "")}`}>
                <span className="progress-phase-dot" />
                {t("step.generating")}
              </div>
              <div className={`progress-phase ${state === "storing" ? "active" : ""}`}>
                <span className="progress-phase-dot" />
                {t("step.finalizing")}
              </div>
            </div>
            <div className="progress-bar-track">
              <div
                className={`progress-bar-fill ${state === "generating" ? "indeterminate" : ""}`}
                style={{ width: `${getProgressPercent()}%` }}
              />
            </div>
          </div>
        )}

        {/* Error */}
        {state === "failed" && error && (
          <div className="error-section" role="alert">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
            </svg>
            <div>
              <p style={{ margin: 0 }}>{error}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--space-2)", marginTop: "var(--space-3)" }}>
                <button
                  className="result-action-btn"
                  onClick={() => { reset(); void startFreshGeneration(); }}
                  type="button"
                >
                  {t("tryAgain")}
                </button>
                {isCreditsError && (
                  <button
                    className="result-action-btn"
                    onClick={handleRequestCredits}
                    disabled={!token || creditRequestState !== 'idle'}
                    type="button"
                  >
                    {creditRequestState === 'sent'
                      ? t("credits.notifiedShort")
                      : creditRequestState === 'sending'
                        ? t("credits.sending")
                        : t("credits.request")}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Result */}
        {state === "complete" && activeTrack && (
          <div className="result-section">
            <div className="result-header-row">
              <div className="result-header">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
                <span>
                  {t("generated", { isActiveVersion: (activeVersion) ? "yes" : "no", versionNumber: activeVersion?.versionNumber ?? 0 })}
                </span>
              </div>
              <div className="result-badges">
                <span className="create-badge">{formatProviderLabel(activeProvider)}</span>
                <span className="create-badge create-badge-policy">{t("notForSale")}</span>
              </div>
            </div>

            {/* Version History */}
            {versions.length > 0 && (
              <fieldset className="version-history-card create-fieldset">
                <legend className="style-chips-label">{t("history")}</legend>
                <div className="version-list">
                  {versions.map((ver) => {
                    const isSelected = ver.trackId === activeTrack.trackId;
                    return (
                      <button
                        key={ver.trackId}
                        type="button"
                        className={`version-chip ${isSelected ? "active" : ""}`}
                        onClick={() => {
                          setActiveTrackId(ver.trackId);
                          setHasPublished(false);
                        }}
                        aria-pressed={isSelected}
                      >
                        <span className="version-chip-title">v{ver.versionNumber}</span>
                        <span className="version-chip-meta">
                          {ver.editInstruction
                            ? `${ver.targetSection ? `${ver.targetSection}: ` : ""}${ver.editInstruction}`
                            : t("initial")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <div className="result-audio">
              <audio key={activeTrack.trackId} controls preload="metadata">
                <source src={getStreamUrl()} />
              </audio>
            </div>

            {/* Song Plan & Section Selector */}
            {activeSongPlan && (
              <fieldset className="song-plan-card create-fieldset">
                <legend className="style-chips-label">{t("plan")}</legend>
                <div className="section-selector-grid">
                  <label className={`section-option ${selectedSection === "" ? "active" : ""}`} htmlFor="section-whole-track">
                    <input
                      id="section-whole-track"
                      type="radio"
                      name="song-plan-section"
                      value=""
                      checked={selectedSection === ""}
                      onChange={() => setSelectedSection("")}
                    />
                    <span className="section-option-name">{t("whole")}</span>
                    <span className="section-option-summary">{t("wholeHint")}</span>
                  </label>
                  {activeSongPlan.sections.map((section) => {
                    const value = section.timestampLabel
                      ? `${section.label} (${section.timestampLabel})`
                      : section.label;
                    const inputId = `section-opt-${section.id}`;
                    return (
                      <label
                        key={section.id}
                        htmlFor={inputId}
                        className={`section-option ${selectedSection === value ? "active" : ""}`}
                      >
                        <input
                          id={inputId}
                          type="radio"
                          name="song-plan-section"
                          value={value}
                          checked={selectedSection === value}
                          onChange={() => setSelectedSection(value)}
                        />
                        <span className="section-option-name">
                          {section.label}
                          {section.timestampLabel ? ` · ${section.timestampLabel}` : ""}
                        </span>
                        {section.summary && (
                          <span className="section-option-summary">{section.summary}</span>
                        )}
                      </label>
                    );
                  })}
                </div>
                {activeSongPlan.rawText && (
                  <div className="song-plan-raw-wrap">
                    <button
                      type="button"
                      className="advanced-toggle"
                      onClick={() => setShowRawPlan((v) => !v)}
                    >
                      {showRawPlan ? t("hidePlan") : t("showPlan")}
                    </button>
                    {showRawPlan && (
                      <pre className="song-plan-raw">{activeSongPlan.rawText}</pre>
                    )}
                  </div>
                )}
              </fieldset>
            )}

            {/* Iterative Edit Branching Form */}
            <form className="edit-branch-form" onSubmit={handleApplyEdit} aria-label={t("refineAria")}>
              <label className="prompt-label" htmlFor="create-edit-instruction">
                {t("refine", { isActiveVersion: (activeVersion) ? "yes" : "no", versionNumber: activeVersion?.versionNumber ?? 0, isSelectedSection: (selectedSection) ? "yes" : "no", selectedSection })}
              </label>
              <textarea
                id="create-edit-instruction"
                name="editInstruction"
                className="edit-branch-textarea"
                placeholder={t("refinePlaceholder")}
                value={editInstruction}
                onChange={(e) => setEditInstruction(e.target.value)}
                maxLength={500}
                rows={2}
                required
              />
              <div className="edit-branch-footer">
                <div className="edit-quote-text" aria-live="polite">
                  {editQuote
                    ? t("editQuote", { providerLabel: formatProviderLabel(editQuote.provider), usdCents: formatUsdCents(editQuote.costCents) })
                    : t("editNote")}
                </div>
                <button
                  type="submit"
                  className="result-action-btn primary"
                  disabled={!editInstruction.trim() || isGenerating}
                >
                  {t("apply")}
                </button>
              </div>
            </form>

            <div className="result-actions">
              <button className="result-action-btn" onClick={handleRegenerate} type="button">
                {t("regenerate")}
              </button>
              <button className="result-action-btn primary" onClick={handleSaveToLibrary} type="button">
                {t("save")}
              </button>
              <button className="result-action-btn" onClick={handleDownload} type="button">
                {t("download")}
              </button>
              <button className="result-action-btn primary" onClick={handleSendToDemucs} type="button">
                {t("sendDemucs")}
              </button>
              <button className="result-action-btn" onClick={reset} type="button">
                {t("discard")}
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={isReplaceConfirmOpen}
        title={t("replace.title")}
        message={t("replace.body")}
        confirmLabel={t("replace.confirm")}
        cancelLabel={t("replace.cancel")}
        variant="warning"
        onConfirm={handleReplaceConfirm}
        onCancel={() => setIsReplaceConfirmOpen(false)}
      />

      <DuplicatePublishWarningModal
        isOpen={isDuplicateWarningOpen}
        onConfirm={handleDuplicateWarningConfirm}
        onCancel={() => setIsDuplicateWarningOpen(false)}
      />

      <AICreationPublishModal
        isOpen={isPublishModalOpen}
        onClose={() => {
          setIsPublishModalOpen(false);
          setPublishActionQueue(null);
        }}
        onPublish={handlePublishConfirm}
        defaultTitle={prompt.trim().slice(0, 60) || "AI Generated Track"}
        defaultAudioUrl={getStreamUrl()}
        action={publishActionQueue ?? 'library'}
        userDisplayName={artistDisplayName}
        token={token ?? undefined}
      />
    </AuthGate>
  );
}

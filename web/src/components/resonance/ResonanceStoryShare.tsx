"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { YearRecap } from "../../lib/api";
import { RESONATE_TAGLINE, type ResonanceCardKind } from "../../lib/resonance";
import { socialShareTargets } from "../../lib/resonanceSocial";
import { pageShareFonts } from "../../lib/resonanceShareImage";
import { storyImageModel } from "../../lib/resonanceStory";
import { canRecordClips, type ClipFormat, hasClip, recordStoryClip } from "../../lib/resonanceStoryClip";
import type { StoryImageFormat } from "../../lib/resonanceStoryImage";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { useResonanceShareLink } from "./useResonanceShareLink";

const FORMATS: Array<{ id: StoryImageFormat }> = [
  { id: "story" },
  { id: "square" },
  { id: "wide" },
];

/** What a post about one story says: the story in a line, then what Resonate is. */
export function storyShareText(recap: YearRecap, kind: ResonanceCardKind): string {
  return `${storyImageModel(recap, kind).alt}. ${RESONATE_TAGLINE}`;
}

/**
 * Share the story on screen: download it as an image in any shape, or, once
 * the listener has made a public link, copy or post a link that opens on this
 * story with its own preview.
 */
export function ResonanceStoryShare({
  recap,
  kind,
  label,
  seed,
  onClose,
}: {
  recap: YearRecap;
  kind: ResonanceCardKind;
  label: string;
  seed: string;
  onClose: () => void;
}) {
  const t = useTranslations("Resonance");
  const { token } = useAuth();
  const { addToast } = useToast();
  const { link, loaded, busy, create, urlFor } = useResonanceShareLink(recap.year);
  const [downloading, setDownloading] = useState<StoryImageFormat | null>(null);
  const [recording, setRecording] = useState<{ format: ClipFormat; share: number } | null>(null);
  const [clipsSupported, setClipsSupported] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const url = urlFor(kind);
  const text = storyShareText(recap, kind);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal?.();
    // Feature checks need the browser, so they run after the first render.
    setClipsSupported(canRecordClips());
  }, []);

  const downloadClip = async (format: ClipFormat) => {
    setRecording({ format, share: 0 });
    try {
      const { blob, extension } = await recordStoryClip(recap, kind, {
        format,
        fonts: pageShareFonts(),
        host: window.location.host,
        onProgress: (share) => setRecording((current) => (current ? { ...current, share } : current)),
      });
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `resonance-${recap.year}-${kind}-${format}.${extension}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      addToast({ type: "success", title: t("clip.saved"), message: t("clip.savedBody") });
    } catch {
      addToast({ type: "error", title: t("clip.failed"), message: t("clip.failedBody") });
    } finally {
      setRecording(null);
    }
  };

  const download = async (format: StoryImageFormat) => {
    if (!token) return;
    setDownloading(format);
    try {
      const query = new URLSearchParams({ story: kind, format, year: String(recap.year), seed });
      const res = await fetch(`/resonance/image?${query}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `resonance-${recap.year}-${kind}-${format}.png`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      addToast({ type: "success", title: t("share.imageSaved"), message: t("share.postAnywhere") });
    } catch {
      addToast({ type: "error", title: t("clip.imageFailed"), message: t("story.pleaseTryLater") });
    } finally {
      setDownloading(null);
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      addToast({ type: "success", title: t("share.linkCopied"), message: t("clip.opensOnStory") });
    } catch {
      addToast({ type: "error", title: t("share.copyFailed"), message: t("share.clipboardBlocked") });
    }
  };

  const makeLink = async () => {
    try {
      await create();
    } catch {
      addToast({ type: "error", title: t("share.linkFailed"), message: t("story.pleaseTryLater") });
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="rz-story-share"
      aria-labelledby="rz-story-share-title"
      onClose={onClose}
    >
      <div className="rz-story-share-head">
        <h2 id="rz-story-share-title">{t("clip.shareNamed", { label })}</h2>
        <button type="button" className="rz-icon-button" onClick={() => dialogRef.current?.close()} aria-label={t("clip.close")}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m6 6 12 12" />
            <path d="M18 6 6 18" />
          </svg>
        </button>
      </div>

      <section className="rz-story-share-part" aria-labelledby="rz-story-download">
        <h3 id="rz-story-download">{t("clip.download")}</h3>
        <div className="rz-share-formats">
          {FORMATS.map((format) => (
            <button
              key={format.id}
              type="button"
              className="rz-chip"
              onClick={() => void download(format.id)}
              disabled={downloading !== null}
              title={t(`format.${format.id}.hint`)}
              aria-busy={downloading === format.id}
            >
              {downloading === format.id ? t("clip.making") : t(`format.${format.id}.label`)}
            </button>
          ))}
        </div>
      </section>

      {clipsSupported && hasClip(kind) && (
        <section className="rz-story-share-part" aria-labelledby="rz-story-clip">
          <h3 id="rz-story-clip">{t("clip.downloadClip")}</h3>
          <div className="rz-share-formats">
            {(["story", "square"] as const).map((format) => (
              <button
                key={format}
                type="button"
                className="rz-chip"
                onClick={() => void downloadClip(format)}
                disabled={recording !== null || downloading !== null}
                aria-busy={recording?.format === format}
              >
                {recording?.format === format
                  ? t("clip.recording", { share: Math.round(recording.share * 100) })
                  : format === "story"
                    ? t("clip.storyClip")
                    : t("clip.squareClip")}
              </button>
            ))}
          </div>
          <p className="rz-note">{t("clip.hint")}</p>
        </section>
      )}

      <section className="rz-story-share-part" aria-labelledby="rz-story-link">
        <h3 id="rz-story-link">{t("clip.link")}</h3>
        {!loaded ? (
          <p className="rz-note">{t("clip.checking")}</p>
        ) : link && url ? (
          <>
            <div className="rz-link-row">
              <input readOnly value={url} aria-label={t("clip.link")} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="rz-button" onClick={() => void copy()}>
                {t("share.copy")}
              </button>
            </div>
            <ul className="rz-share-social-list" aria-label={t("clip.postAria")}>
              {socialShareTargets(text, url).map((target) => (
                <li key={target.id}>
                  <a className="rz-chip rz-social" href={target.href} target="_blank" rel="noopener noreferrer">
                    {target.label}
                    <span className="visually-hidden">{" "}{t("clip.newTab")}</span>
                  </a>
                </li>
              ))}
            </ul>
            <p className="rz-note">{t("clip.preview")}</p>
          </>
        ) : (
          <>
            <p className="rz-note">
              {t("clip.linkLead", { year: recap.year })}
            </p>
            <button type="button" className="rz-button rz-button-primary" onClick={() => void makeLink()} disabled={busy}>
              {t("share.makeLink")}
            </button>
          </>
        )}
      </section>
    </dialog>
  );
}

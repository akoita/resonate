import { useKnownText } from "../../i18n/CatalogProvider";
import React from "react";
import { useTranslations } from "next-intl";
import {
  momentKindGlyph,
  momentKindLabel,
  normalizeMomentKind,
} from "./punchlineMomentKind";
import "../../styles/punchline.css";
import { formatClipDuration, formatEditionLabel, formatPriceCents, maskSensitiveLyric, rightsLabelText } from "./punchlineDropHelpers";

/**
 * Deterministic hue (0-359) from a seed string, so every moment gets its own
 * stable accent color — no two cards in a drop look identical, and the same
 * moment always renders the same. Exported for tests.
 */
export function hueFromSeed(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return ((hash % 360) + 360) % 360;
}

/**
 * On the no-artwork card the lyric IS the poster, so type scales inversely with
 * length — a short slogan fills the canvas, a long verse steps down to stay
 * readable. Sized by trimmed length. Exported for tests.
 */
export function lyricPosterClass(lyric: string): string {
  const length = lyric.trim().length;
  if (length <= 70) return "punchline-card-art-lyric--xl";
  if (length <= 130) return "punchline-card-art-lyric--lg";
  return "punchline-card-art-lyric--md";
}

/**
 * Live preview of a collectible moment card (#484).
 *
 * Pure presentational — the same card renders from the editor's live fields
 * (preview-before-publish) and from a persisted moment (published summary). No
 * hooks, so it renders under `renderToStaticMarkup` in tests.
 */
export interface PunchlineCollectibleCardProps {
  title: string;
  lyricText: string;
  artworkUrl?: string | null;
  durationMs: number;
  editionSize: number;
  /** Integer cents; 0 renders "Free to claim". */
  priceCents: number;
  rightsLabel: string;
  /**
   * Presentation kind (#1476): punchline, crescendo, hook or solo. Drives the
   * kind chip and `data-kind` flavour; omitted reads as punchline.
   */
  momentKind?: string | null;
  /** Shown on published cards. */
  collectedCount?: number;
  /** Animates the waveform ribbon while this moment's clip is playing. */
  playing?: boolean;
  /** Image loading policy for the surface hosting the card. */
  imageLoading?: "eager" | "lazy";
  /** Image decode policy for the surface hosting the card. */
  imageDecoding?: "sync" | "async" | "auto";
}

export function PunchlineCollectibleCard({
  title,
  lyricText,
  artworkUrl,
  durationMs,
  editionSize,
  priceCents,
  rightsLabel,
  momentKind,
  collectedCount,
  playing,
  imageLoading,
  imageDecoding,
}: PunchlineCollectibleCardProps) {
  const t = useTranslations("Drops");
  const say = useKnownText();
  const displayTitle = title.trim() || t("untitledMoment");
  // Display-only masking of socially-weighted words: the stored lyric is never
  // mutated — the card just doesn't broadcast them on discovery surfaces.
  const displayLyric = maskSensitiveLyric(lyricText.trim());
  const hue = hueFromSeed(displayTitle + lyricText);

  return (
    <div
      className="punchline-card"
      data-testid="punchline-collectible-card"
      data-kind={normalizeMomentKind(momentKind)}
      style={{ ["--card-hue" as never]: hue }}
    >
      <div className="punchline-card-art">
        {artworkUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- artist-supplied remote/ipfs thumbnail; upload is out of scope
          <img
            className="punchline-card-art-img"
            src={artworkUrl}
            alt={t("card.artworkAlt", { displayTitle })}
            loading={imageLoading}
            decoding={imageDecoding}
          />
        ) : (
          <div className="punchline-card-art-placeholder" aria-hidden="true">
            <span className="punchline-card-quote">“</span>
            <span
              className={`punchline-card-art-lyric ${lyricPosterClass(displayLyric)}`}
            >
              {displayLyric.length > 180
                ? `${displayLyric.slice(0, 180)}…`
                : displayLyric || "…"}
            </span>
          </div>
        )}
        <span className="punchline-card-serial" aria-hidden="true">
          № 1–{editionSize}
        </span>
        <span className="punchline-card-duration">
          {formatClipDuration(Math.max(0, durationMs))}
        </span>
        <span className="punchline-card-holo" aria-hidden="true" />
        <span
          className={`punchline-card-wave ${playing ? "is-playing" : ""}`}
          aria-hidden="true"
        >
          {Array.from({ length: 14 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
      </div>

      <div className="punchline-card-body">
        <span className="punchline-card-kind">
          <span aria-hidden="true">{momentKindGlyph(momentKind)}</span>{" "}
          {momentKindLabel(momentKind)}
        </span>
        <h5 className="punchline-card-title">{displayTitle}</h5>
        {artworkUrl ? (
          displayLyric ? (
            <p className="punchline-card-lyric">“{displayLyric}”</p>
          ) : null
        ) : !displayLyric ? (
          <p className="punchline-card-lyric is-placeholder">
            {t("card.addLyric")}
          </p>
        ) : null}

        <div className="punchline-card-meta">
          <span className="punchline-card-edition">
            {say(formatEditionLabel(editionSize))}
          </span>
          <span className="punchline-card-price">
            {say(formatPriceCents(priceCents))}
          </span>
        </div>

        {typeof collectedCount === "number" && (
          <div className="punchline-card-collected">
            {t("collectedCount", { collectedCount })}
          </div>
        )}

        <span className="punchline-card-rights">
          {rightsLabelText(rightsLabel, t)}
        </span>
      </div>
    </div>
  );
}

export default PunchlineCollectibleCard;

"use client";

import { useTranslations } from "next-intl";
import {
  EMPTY_COMPOSITION_DRAFT,
  isDraftEmpty,
  validateCompositionDraft,
} from "../../lib/composition";
import { formatFileSize, type UploadGap, type UploadTrack } from "../../lib/releaseUpload";
import { CompositionEditor } from "../catalog/CompositionEditor";
import { ArtistAutocomplete, ArtistTagInput } from "../ui/ArtistAutocomplete";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { AiDeclaration } from "./AiDeclaration";
import { UploadFold } from "./UploadFold";
import { UploadTrackParts } from "./UploadTrackParts";
import styles from "./upload.module.css";

type Props = {
  track: UploadTrack;
  position: number;
  total: number;
  token: string | null;
  primaryArtist: string;
  playing: boolean;
  /** What this track still needs, once Publish was pressed. */
  gaps: UploadGap[];
  onTogglePlay: () => void;
  onRemove: () => void;
  onChange: (patch: Partial<UploadTrack["metadata"]>) => void;
  /** The artist's own parts of the track changed. */
  onPartsChange: (parts: NonNullable<UploadTrack["parts"]>) => void;
  onCopyComposition: () => void;
};

/** One track of the release being uploaded (#3032). */
export function UploadTrackCard({
  track,
  position,
  total,
  token,
  primaryArtist,
  playing,
  gaps,
  onTogglePlay,
  onRemove,
  onChange,
  onPartsChange,
  onCopyComposition,
}: Props) {
  const t = useTranslations("Upload");
  const { metadata } = track;
  const titleId = `track-title-${track.id}`;
  const titleMissing = gaps.some((gap) => gap.field === "trackTitle");
  const aiProblem = gaps.some((gap) => gap.field === "aiDisclosure")
    ? "aiDisclosure" as const
    : gaps.some((gap) => gap.field === "aiFacets") ? "aiFacets" as const : null;
  const name = metadata.title.trim() || track.name;
  const composition = metadata.composition;
  const state = [
    metadata.featuredArtists.trim() ? t("detailsFeaturing", { names: metadata.featuredArtists }) : null,
    metadata.isrc.trim() ? `ISRC ${metadata.isrc}` : null,
    composition && !isDraftEmpty(composition) ? t("detailsWriters") : null,
    t(metadata.explicit ? "detailsExplicit" : "detailsNotExplicit"),
  ].filter(Boolean).join(" · ");

  return (
    <li className={styles.track}>
      <div className={styles.trackHead}>
        <button
          type="button"
          className={styles.play}
          onClick={onTogglePlay}
          aria-pressed={playing}
          aria-label={t("listen", { name })}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            {playing ? <path d="M7 5h4v14H7zM13 5h4v14h-4z" /> : <path d="M8 5v14l11-7z" />}
          </svg>
        </button>
        <div className={styles.field}>
          <label htmlFor={titleId}>{total > 1 ? t("trackNumber", { position }) : t("trackTitle")}</label>
          <Input
            id={titleId}
            value={metadata.title}
            onChange={(event) => onChange({ title: event.target.value })}
            aria-invalid={titleMissing || undefined}
            aria-describedby={`${titleId}-file`}
          />
          <p id={`${titleId}-file`} className={titleMissing ? styles.error : styles.file}>
            {titleMissing
              ? t("trackTitleMissing")
              : track.status === "reading" ? t("reading") : `${track.name} · ${formatFileSize(track.file.size, t("byte"))}`}
          </p>
        </div>
        <button type="button" className={styles.remove} onClick={onRemove} aria-label={t("removeTrack", { name })}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <AiDeclaration
        trackId={track.id}
        trackTitle={name}
        value={metadata.aiDisclosure}
        onChange={(aiDisclosure) => onChange({ aiDisclosure })}
        problem={aiProblem}
      />

      <UploadFold title={t("trackDetails")} state={state}>
        <div className={styles.field}>
          <label htmlFor={`track-artist-${track.id}`}>{t("trackArtist")}</label>
          <ArtistAutocomplete
            token={token}
            id={`track-artist-${track.id}`}
            value={metadata.artist}
            placeholder={primaryArtist}
            onChange={(artist) => onChange({ artist })}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor={`track-featured-${track.id}`}>{t("featured")}</label>
          <ArtistTagInput
            token={token}
            id={`track-featured-${track.id}`}
            placeholder={t("featuredPlaceholder")}
            value={metadata.featuredArtists}
            onChange={(featuredArtists) => onChange({ featuredArtists })}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor={`track-isrc-${track.id}`}>{t("isrc")}</label>
          <Input
            id={`track-isrc-${track.id}`}
            placeholder={ISRC_EXAMPLE}
            value={metadata.isrc}
            onChange={(event) => onChange({ isrc: event.target.value })}
          />
        </div>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={metadata.explicit}
            onChange={(event) => onChange({ explicit: event.target.checked })}
          />
          {t("explicit")}
        </label>
        <details className="upload-composition" id={`track-composition-${track.id}`}>
          <summary>{t("composition")}</summary>
          <p className="composition-editor__hint">{t("compositionHelp")}</p>
          <CompositionEditor
            idPrefix={`upload-composition-${track.id}`}
            value={composition ?? EMPTY_COMPOSITION_DRAFT}
            errors={composition ? validateCompositionDraft(composition) : {}}
            onChange={(next) => onChange({ composition: next })}
          />
          {total > 1 ? (
            <Button variant="ghost" onClick={onCopyComposition} disabled={!composition}>
              {t("compositionCopy")}
            </Button>
          ) : null}
        </details>
      </UploadFold>

      <UploadTrackParts trackId={track.id} parts={track.parts} onChange={onPartsChange} />
    </li>
  );
}

const ISRC_EXAMPLE = "USRC17607839";

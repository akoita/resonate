import type { CSSProperties } from "react";
import { useTranslations } from "next-intl";
import type { TrackDescriptor } from "../../lib/api";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";

export type TrackDescriptorTagsProps = {
  descriptor?: TrackDescriptor | null;
};

type TagKey = Parameters<Translator<"TrackTags">>[0];

const TEMPO_LABEL: Record<NonNullable<TrackDescriptor["tempoBand"]>, TagKey> = {
  slow: "tempo.slow",
  mid: "tempo.mid",
  fast: "tempo.fast",
};

const ENERGY_LABEL: Record<NonNullable<TrackDescriptor["energyBand"]>, TagKey> = {
  low: "energy.low",
  medium: "energy.medium",
  high: "energy.high",
};

const VOCAL_LABEL: Record<NonNullable<TrackDescriptor["vocal"]>, TagKey> = {
  vocal: "voice.vocal",
  instrumental: "voice.instrumental",
};

/** The measured sound tags of a track (tempo, energy, vocals). They cannot be edited. */
export function trackDescriptorSoundLabels(
  descriptor: TrackDescriptor | null | undefined,
  t: Translator<"TrackTags">,
): string[] {
  if (!descriptor) return [];
  return [
    ...(descriptor.tempoBand ? [t(TEMPO_LABEL[descriptor.tempoBand])] : []),
    ...(descriptor.energyBand ? [t(ENERGY_LABEL[descriptor.energyBand])] : []),
    ...(descriptor.vocal ? [t(VOCAL_LABEL[descriptor.vocal])] : []),
  ];
}

/** The tags of a track, in reading order: families, styles, then sound. */
export function trackDescriptorTagLabels(
  descriptor: TrackDescriptor | null | undefined,
  t: Translator<"TrackTags">,
  say: (text: string) => string = (text) => text,
): string[] {
  if (!descriptor) return [];
  return [
    ...descriptor.familyLabels.map(say),
    ...descriptor.subGenres,
    ...trackDescriptorSoundLabels(descriptor, t),
  ].filter(Boolean);
}

const chipStyle: CSSProperties = {
  display: "inline-block",
  padding: "1px 8px",
  borderRadius: 12,
  fontSize: 11,
  color: "#d4d4d8",
  background: "rgba(255, 255, 255, 0.06)",
  border: "1px solid rgba(255, 255, 255, 0.12)",
};

/**
 * Read-only tags of a track (#2240): the ones Resonate suggested, or the ones
 * the release team corrected (#2292, see `TrackDescriptorEditor` for the
 * editing control). There is nothing to click here. Renders nothing when the
 * track has no tags. Tag text is plain text (React escapes it).
 */
export function TrackDescriptorTags({ descriptor }: TrackDescriptorTagsProps) {
  const say = useKnownText();
  const t = useTranslations("TrackTags");
  const labels = trackDescriptorTagLabels(descriptor, t, say);
  if (labels.length === 0) return null;
  return (
    <div
      className="track-descriptor-tags"
      data-testid="track-descriptor-tags"
      style={{ marginTop: 5 }}
      onClick={(event) => event.stopPropagation()}
    >
      <ul
        aria-label={descriptor?.source === "artist" ? t("track") : t("suggested")}
        style={{ display: "flex", flexWrap: "wrap", gap: 4, margin: 0, padding: 0, listStyle: "none" }}
      >
        {labels.map((label, index) => (
          <li key={`${label}:${index}`} style={chipStyle}>
            {label}
          </li>
        ))}
      </ul>
      <p style={{ margin: "3px 0 0", fontSize: 11, color: "#a1a1aa" }}>
        {descriptor?.source === "artist"
          ? t("corrected")
          : t("suggestedBody")}
      </p>
    </div>
  );
}

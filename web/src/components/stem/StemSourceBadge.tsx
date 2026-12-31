"use client";

import "../../styles/stem-source-badge.css";
import {
  STEM_SOURCE_LABELS,
  stemSourceTitle,
  type StemSource,
} from "../../lib/stemSource";
import { useKnownText } from "../../i18n/CatalogProvider";

interface StemSourceBadgeProps {
  source: StemSource | null | undefined;
  separationModel?: string | null;
  className?: string;
}

/**
 * "Official" (the artist's lossless parts) or "Separated (AI)" next to a stem
 * wherever it is sold (#1976). Renders nothing for a full-mix row.
 */
export function StemSourceBadge({ source, separationModel, className }: StemSourceBadgeProps) {
  const say = useKnownText();
  if (!source) return null;
  return (
    <span
      className={`stem-source-badge stem-source-badge--${source}${className ? ` ${className}` : ""}`}
      data-source={source}
      title={say(stemSourceTitle(source, separationModel))}
    >
      {say(STEM_SOURCE_LABELS[source])}
    </span>
  );
}

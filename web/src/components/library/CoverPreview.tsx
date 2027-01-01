"use client";

import { useImperativeHandle, useState, type Ref } from "react";
import { CoverThumb } from "../ui/CoverThumb";
import { MarqueeText } from "../ui/MarqueeText";

export type CoverPreviewHandle = {
  show: (cover: { url: string; title: string }) => void;
  hide: () => void;
};

/**
 * The large cover shown while the pointer is on a small one. It keeps its own
 * state, so moving over a long list does not re-render the list.
 */
export function CoverPreview({ ref }: { ref: Ref<CoverPreviewHandle> }) {
  const [cover, setCover] = useState<{ url: string; title: string } | null>(null);
  useImperativeHandle(ref, () => ({ show: setCover, hide: () => setCover(null) }), []);
  if (!cover) return null;
  return (
    <div className="artwork-preview-overlay">
      <CoverThumb src={cover.url} alt={cover.title} size={300} className="artwork-preview-image" />
      <MarqueeText text={cover.title} className="artwork-preview-title" />
    </div>
  );
}

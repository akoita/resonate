"use client";

import { useEffect, useRef, useState } from "react";
import type { YearRecap } from "../../lib/api";
import { RESONANCE_HREF, type ResonanceArchetype, shareText } from "../../lib/resonance";
import { canvasToBlob, drawShareCard, SHARE_FORMATS, type ShareFormat } from "../../lib/resonanceShareImage";
import { useToast } from "../ui/Toast";

const FORMAT_ORDER: ShareFormat[] = ["story", "square", "wide"];

function pageFont(): string {
  if (typeof document === "undefined") return "sans-serif";
  return getComputedStyle(document.body).fontFamily || "sans-serif";
}

/**
 * Share the year as an image in the shape each channel wants. The image holds
 * numbers and names only, and the link opens the visitor's own Resonance, never
 * the sharer's: nothing about this listener is published by sharing it.
 */
export function ResonanceSharePanel({
  recap,
  archetype,
  seed,
}: {
  recap: YearRecap;
  archetype: ResonanceArchetype;
  seed: string;
}) {
  const [format, setFormat] = useState<ShareFormat>("story");
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { addToast } = useToast();
  const fileName = `resonance-${recap.year}-${format}.png`;

  useEffect(() => {
    let cancelled = false;
    const draw = () => {
      if (cancelled || !canvasRef.current) return;
      drawShareCard(canvasRef.current, recap, archetype, {
        format,
        fontFamily: pageFont(),
        seed,
        host: window.location.host,
      });
    };
    draw();
    // Redraw once the brand font is in.
    void document.fonts?.ready.then(draw);
    return () => {
      cancelled = true;
    };
  }, [recap, archetype, seed, format]);

  const link = () => `${window.location.origin}${RESONANCE_HREF}`;

  const download = async () => {
    const blob = canvasRef.current ? await canvasToBlob(canvasRef.current) : null;
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const share = async () => {
    setBusy(true);
    try {
      const blob = canvasRef.current ? await canvasToBlob(canvasRef.current) : null;
      const text = shareText(recap, archetype);
      const file = blob ? new File([blob], fileName, { type: "image/png" }) : null;
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text, title: `My ${recap.year} in Resonance` });
      } else if (typeof navigator.share === "function") {
        await navigator.share({ text, url: link(), title: `My ${recap.year} in Resonance` });
      } else {
        await download();
        addToast({ type: "success", title: "Image saved", message: "Post it wherever you like." });
      }
    } catch (error) {
      if ((error as DOMException)?.name !== "AbortError") {
        addToast({ type: "error", title: "Couldn't share", message: "Try downloading the image instead." });
      }
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${shareText(recap, archetype)} ${link()}`);
      addToast({ type: "success", title: "Copied", message: "Your caption and link are ready to paste." });
    } catch {
      addToast({ type: "error", title: "Couldn't copy", message: "Your browser blocked the clipboard." });
    }
  };

  return (
    <div className="rz-share">
      <div className="rz-share-formats" role="group" aria-label="Image shape">
        {FORMAT_ORDER.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={format === option}
            className={`rz-chip${format === option ? " is-active" : ""}`}
            onClick={() => setFormat(option)}
            title={SHARE_FORMATS[option].hint}
          >
            {SHARE_FORMATS[option].label}
          </button>
        ))}
      </div>
      <div className={`rz-share-preview is-${format}`}>
        <canvas ref={canvasRef} role="img" aria-label={`${SHARE_FORMATS[format].label} image: ${shareText(recap, archetype)}`} />
      </div>
      <div className="rz-share-actions">
        <button type="button" className="rz-button rz-button-primary" onClick={() => void share()} disabled={busy}>
          Share
        </button>
        <button type="button" className="rz-button" onClick={() => void download()}>
          Download
        </button>
        <button type="button" className="rz-button" onClick={() => void copy()}>
          Copy caption
        </button>
      </div>
    </div>
  );
}

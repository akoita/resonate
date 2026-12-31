"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { YearRecap } from "../../lib/api";
import { RESONANCE_HREF, type ResonanceArchetype, shareText } from "../../lib/resonance";
import { canvasToBlob, drawShareCard, pageShareFonts, type ShareFormat } from "../../lib/resonanceShareImage";
import { type SocialTarget, socialShareTargets } from "../../lib/resonanceSocial";
import { useToast } from "../ui/Toast";
import { useResonanceShareLink } from "./useResonanceShareLink";

const FORMAT_ORDER: ShareFormat[] = ["story", "square", "wide"];

/**
 * Share the year as an image in the shape each channel wants. The image holds
 * numbers and names only. Without a public link, a shared link opens the
 * visitor's own Resonance; once the listener makes one (opt-in, revocable),
 * posts carry that link and its preview shows this year's card.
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
  const t = useTranslations("Resonance");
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
        fonts: pageShareFonts(),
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

  const publicLink = useResonanceShareLink(recap.year);
  const publicUrl = publicLink.urlFor(null);
  const link = () => publicUrl ?? `${window.location.origin}${RESONANCE_HREF}`;
  // Known only in the browser; the post links render after the panel opens.
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);
  const shareUrl = publicUrl ?? `${origin}${RESONANCE_HREF}`;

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
      const text = shareText(recap, archetype, t);
      const file = blob ? new File([blob], fileName, { type: "image/png" }) : null;
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text, title: t("share.title", { year: recap.year }) });
      } else if (typeof navigator.share === "function") {
        await navigator.share({ text, url: link(), title: t("share.title", { year: recap.year }) });
      } else {
        await download();
        addToast({ type: "success", title: t("share.imageSaved"), message: t("share.postAnywhere") });
      }
    } catch (error) {
      if ((error as DOMException)?.name !== "AbortError") {
        addToast({ type: "error", title: t("share.failed"), message: t("share.tryDownload") });
      }
    } finally {
      setBusy(false);
    }
  };

  /**
   * Runs as the post link opens the network's compose page in a new tab. The
   * image goes to the clipboard (started inside the click, as browsers
   * require) so it can be pasted into the post; where that is refused, or the
   * network takes no pasted image, the image is saved instead.
   */
  const postOn = (target: SocialTarget) => {
    // A public link brings its own preview image: nothing to paste.
    if (publicUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const name = target.label;
    const canPaste =
      target.pasteImage && typeof ClipboardItem !== "undefined" && typeof navigator.clipboard?.write === "function";
    if (canPaste) {
      const blob = canvasToBlob(canvas).then((value) => {
        if (!value) throw new Error("No image");
        return value;
      });
      navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).then(
        () => addToast({ type: "success", title: t("share.imageCopied"), message: t("share.pasteInto", { name }) }),
        () =>
          void download().then(() =>
            addToast({ type: "success", title: t("share.imageSaved"), message: t("share.attachTo", { name }) }),
          ),
      );
      return;
    }
    void download().then(() =>
      addToast({ type: "success", title: t("share.imageSaved"), message: t("share.attachTo", { name }) }),
    );
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${shareText(recap, archetype, t)} ${link()}`);
      addToast({ type: "success", title: t("share.copied"), message: t("share.captionReady") });
    } catch {
      addToast({ type: "error", title: t("share.copyFailed"), message: t("share.clipboardBlocked") });
    }
  };

  return (
    <div className="rz-share">
      <div className="rz-share-formats" role="group" aria-label={t("share.shapeAria")}>
        {FORMAT_ORDER.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={format === option}
            className={`rz-chip${format === option ? " is-active" : ""}`}
            onClick={() => setFormat(option)}
            title={t(`format.${option}.hint`)}
          >
            {t(`format.${option}.label`)}
          </button>
        ))}
      </div>
      <div className={`rz-share-preview is-${format}`}>
        <canvas ref={canvasRef} role="img" aria-label={t("share.imageAria", { label: t(`format.${format}.label`), shareText: shareText(recap, archetype, t) })} />
      </div>
      <div className="rz-share-actions">
        <button type="button" className="rz-button rz-button-primary" onClick={() => void share()} disabled={busy}>
          {t("share.share")}
        </button>
        <button type="button" className="rz-button" onClick={() => void download()}>
          {t("share.download")}
        </button>
        <button type="button" className="rz-button" onClick={() => void copy()}>
          {t("share.copyCaption")}
        </button>
      </div>
      <div className="rz-share-public">
        <p className="rz-share-social-label">{t("share.publicLink")}</p>
        {publicLink.link && publicUrl ? (
          <>
            <div className="rz-link-row">
              <input readOnly value={publicUrl} aria-label={t("share.publicLinkAria")} onFocus={(event) => event.currentTarget.select()} />
              <button
                type="button"
                className="rz-button"
                onClick={() =>
                  void navigator.clipboard.writeText(publicUrl).then(
                    () => addToast({ type: "success", title: t("share.linkCopied"), message: t("share.anyoneCanWatch") }),
                    () => addToast({ type: "error", title: t("share.copyFailed"), message: t("share.clipboardBlocked") }),
                  )
                }
              >
                {t("share.copy")}
              </button>
            </div>
            <p className="rz-note">
              {t("share.linkNote")}{" "}
              <button
                type="button"
                className="rz-inline-link"
                disabled={publicLink.busy}
                onClick={() =>
                  void publicLink.revoke().then(
                    () => addToast({ type: "success", title: t("share.stopped"), message: t("share.linkDead") }),
                    () => addToast({ type: "error", title: t("share.stopFailed"), message: t("story.tryAgain") }),
                  )
                }
              >
                {t("share.stop")}
              </button>
            </p>
          </>
        ) : (
          <>
            <p className="rz-note">
              {t("share.linkLead", { year: recap.year })}
            </p>
            <button
              type="button"
              className="rz-button"
              disabled={publicLink.busy || !publicLink.loaded}
              onClick={() =>
                void publicLink.create().catch(() =>
                  addToast({ type: "error", title: t("share.linkFailed"), message: t("story.pleaseTryLater") }),
                )
              }
            >
              {t("share.makeLink")}
            </button>
          </>
        )}
      </div>
      <div className="rz-share-social">
        <p className="rz-share-social-label" id="rz-post-on">
          {t("share.postOn")}
        </p>
        <ul className="rz-share-social-list" aria-labelledby="rz-post-on">
          {socialShareTargets(shareText(recap, archetype, t), shareUrl).map((target) => (
            <li key={target.id}>
              <a
                className="rz-chip rz-social"
                href={target.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => postOn(target)}
              >
                {target.label}
                <span className="visually-hidden">
                  {publicUrl ? t("share.newTab") : t("share.newTabImage")}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

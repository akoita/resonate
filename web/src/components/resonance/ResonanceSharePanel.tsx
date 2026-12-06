"use client";

import { useEffect, useRef, useState } from "react";
import type { YearRecap } from "../../lib/api";
import { RESONANCE_HREF, type ResonanceArchetype, shareText } from "../../lib/resonance";
import { canvasToBlob, drawShareCard, SHARE_FORMATS, type ShareFonts, type ShareFormat } from "../../lib/resonanceShareImage";
import { type SocialTarget, socialShareTargets } from "../../lib/resonanceSocial";
import { useToast } from "../ui/Toast";
import { useResonanceShareLink } from "./useResonanceShareLink";

const FORMAT_ORDER: ShareFormat[] = ["story", "square", "wide"];

/** The page's own font stacks, so the card draws in the brand faces once they load. */
function pageFonts(): ShareFonts {
  if (typeof document === "undefined") return { sans: "sans-serif", serif: "Georgia, serif", mono: "monospace" };
  const body = getComputedStyle(document.body);
  const page = document.querySelector(".rz-page");
  const serif = page ? getComputedStyle(page).getPropertyValue("--font-rz-serif").trim() : "";
  const mono = body.getPropertyValue("--font-mono").trim();
  return {
    sans: body.fontFamily || "sans-serif",
    serif: serif ? `${serif}, Georgia, serif` : "Georgia, serif",
    mono: mono ? `${mono}, monospace` : "monospace",
  };
}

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
        fonts: pageFonts(),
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
        () => addToast({ type: "success", title: "Image copied", message: `Paste it into your ${name} post.` }),
        () =>
          void download().then(() =>
            addToast({ type: "success", title: "Image saved", message: `Attach it to your ${name} post.` }),
          ),
      );
      return;
    }
    void download().then(() =>
      addToast({ type: "success", title: "Image saved", message: `Attach it to your ${name} post.` }),
    );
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
      <div className="rz-share-public">
        <p className="rz-share-social-label">Public link</p>
        {publicLink.link && publicUrl ? (
          <>
            <div className="rz-link-row">
              <input readOnly value={publicUrl} aria-label="Public link to your year" onFocus={(event) => event.currentTarget.select()} />
              <button
                type="button"
                className="rz-button"
                onClick={() =>
                  void navigator.clipboard.writeText(publicUrl).then(
                    () => addToast({ type: "success", title: "Link copied", message: "Anyone with it can watch your year." }),
                    () => addToast({ type: "error", title: "Couldn't copy", message: "Your browser blocked the clipboard." }),
                  )
                }
              >
                Copy
              </button>
            </div>
            <p className="rz-note">
              Anyone with the link can watch this year, never your name or account.{" "}
              <button
                type="button"
                className="rz-inline-link"
                disabled={publicLink.busy}
                onClick={() =>
                  void publicLink.revoke().then(
                    () => addToast({ type: "success", title: "Stopped sharing", message: "The link no longer works." }),
                    () => addToast({ type: "error", title: "Couldn't stop sharing", message: "Please try again." }),
                  )
                }
              >
                Stop sharing
              </button>
            </p>
          </>
        ) : (
          <>
            <p className="rz-note">
              A link anyone can open to watch your {recap.year}, with your card as its preview. It never shows your name
              or account, and you can stop sharing at any time.
            </p>
            <button
              type="button"
              className="rz-button"
              disabled={publicLink.busy || !publicLink.loaded}
              onClick={() =>
                void publicLink.create().catch(() =>
                  addToast({ type: "error", title: "Couldn't make a link", message: "Please try again in a moment." }),
                )
              }
            >
              Make a public link
            </button>
          </>
        )}
      </div>
      <div className="rz-share-social">
        <p className="rz-share-social-label" id="rz-post-on">
          Post on
        </p>
        <ul className="rz-share-social-list" aria-labelledby="rz-post-on">
          {socialShareTargets(shareText(recap, archetype), shareUrl).map((target) => (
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
                  {publicUrl ? " (opens in a new tab)" : " (opens in a new tab, with your image copied or saved)"}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

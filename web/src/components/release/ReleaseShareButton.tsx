"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import type { ShareableTrack } from "../../lib/listeningShare";
import type { Release } from "../../lib/api";
import SocialShare from "../social/SocialShare";
import { ReleaseImageLinks } from "./ReleaseImageLinks";
import styles from "./release.module.css";

/**
 * Share a release from its header (#3029): a native popover with the same
 * channels and copy rules as the player's Share. The browser closes it on
 * Escape or a tap outside and returns focus to the button.
 */
export function ReleaseShareButton({ share, release }: { share: ShareableTrack; /** Set when it has share images. */ release: Release | null }) {
  const t = useTranslations("Release");
  const id = `release-share${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <>
      <button type="button" className={`ui-btn ui-btn-ghost btn-save ${styles.shareButton}`} popoverTarget={id}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
          <polyline points="16 6 12 2 8 6" />
          <line x1="12" y1="2" x2="12" y2="15" />
        </svg>
        <span>{t("share")}</span>
      </button>
      <div id={id} popover="auto" role="dialog" aria-label={t("shareTitle", { title: share.title })} className={styles.sharePopover}>
        <p className={styles.shareTitle}>{t("shareTitle", { title: share.title })}</p>
        <SocialShare track={share} source="release_page" />
        {release ? <ReleaseImageLinks release={release} /> : null}
      </div>
    </>
  );
}

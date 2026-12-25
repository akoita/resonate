"use client";

import { formatHoldDate } from "../consent/deliveryConsent";
import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type {
  PunchlineCollectibleItem,
  PunchlineUnlockGrantItem,
} from "../../lib/api";
import { PunchlineCollectibleCard } from "./PunchlineCollectibleCard";
import { resolveClipUrl } from "./punchlineCollectHelpers";
import { MomentShareButton } from "./MomentShareButton";
import {
  collectedMomentShareMessage,
  type CollectedMomentShareInput,
} from "../../lib/collectibleShare";
import "../../styles/punchline.css";
import { activeLocale } from "../../i18n/format";
import type { Translator } from "../../i18n/translator";

/**
 * Collector inventory (#487) — the "Moments" tab in the Library.
 *
 * Presentation-only: the Library page owns the fetch (like the stems tab) and
 * passes the caller-scoped items down. Owned moments group by drop with set
 * progress ("you own N of M" / "Set complete"), each rendered as the same
 * collectible card fans collected from, plus edition number, acquisition date,
 * clip playback, and a link back to the release.
 */

export interface PunchlineInventoryProps {
  items: PunchlineCollectibleItem[];
  /** Granted set rewards (#488), revealed for completed drops. */
  unlocks?: PunchlineUnlockGrantItem[];
  loading: boolean;
  signedIn: boolean;
}

export type InventoryDropGroup = {
  dropId: string;
  dropTitle: string | null;
  trackTitle: string | null;
  releaseId: string | null;
  artistName: string | null;
  /** Total moments in the drop (set size). */
  momentCount: number;
  items: PunchlineCollectibleItem[];
  complete: boolean;
};

/** Group owned items by drop, newest acquisition first, set progress attached. */
export function groupCollectiblesByDrop(
  items: PunchlineCollectibleItem[],
): InventoryDropGroup[] {
  const groups = new Map<string, InventoryDropGroup>();
  for (const item of items) {
    let group = groups.get(item.drop.id);
    if (!group) {
      group = {
        dropId: item.drop.id,
        dropTitle: item.drop.title,
        trackTitle: item.drop.trackTitle,
        releaseId: item.drop.releaseId,
        artistName: item.drop.artistName,
        momentCount: item.drop.momentCount,
        items: [],
        complete: false,
      };
      groups.set(item.drop.id, group);
    }
    group.items.push(item);
  }
  for (const group of groups.values()) {
    group.complete =
      group.momentCount > 0 && group.items.length >= group.momentCount;
  }
  return [...groups.values()];
}

/** "Acquired Jul 11, 2026" — acquisition line under a card. */
export function formatAcquiredAt(acquiredAt: string | null, t: Translator<"Drops">): string | null {
  if (!acquiredAt) {
    return null;
  }
  const date = new Date(acquiredAt);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return t("inventory.acquired", { localeDateString: date.toLocaleDateString(activeLocale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
  }) });
}

export function PunchlineInventory({
  items,
  unlocks,
  loading,
  signedIn,
}: PunchlineInventoryProps) {
  const t = useTranslations("Drops");
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);

  const stopClip = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    }
    setPlayingId(null);
  }, []);

  useEffect(() => () => stopClip(), [stopClip]);

  const playBonusClip = useCallback(
    (dropId: string, clipAssetUri: string) => {
      const url = resolveClipUrl(clipAssetUri);
      if (!url) {
        setPlayError(t("inventory.bonusUnavailable"));
        return;
      }
      stopClip();
      setPlayError(null);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.addEventListener("ended", stopClip);
      audio.addEventListener("error", () => {
        stopClip();
        setPlayError(t("inventory.bonusFailed"));
      });
      audio
        .play()
        .then(() => setPlayingId(`bonus-${dropId}`))
        .catch(() => stopClip());
    },
    [stopClip, t],
  );

  const playClip = useCallback(
    (item: PunchlineCollectibleItem) => {
      const url = resolveClipUrl(item.moment.clipAssetUri);
      if (!url) {
        setPlayError(t("inventory.clipUnavailable"));
        return;
      }
      stopClip();
      setPlayError(null);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.addEventListener("ended", stopClip);
      audio.addEventListener("error", () => {
        stopClip();
        setPlayError(t("collect.clipFailed"));
      });
      audio
        .play()
        .then(() => setPlayingId(item.id))
        .catch(() => stopClip());
    },
    [stopClip, t],
  );

  if (!signedIn) {
    return (
      <div className="punchline-inventory-empty">
        <span className="punchline-inventory-empty-icon" aria-hidden="true">
          🎤
        </span>
        <h4>{t("inventory.signedOutTitle")}</h4>
        <p>
          {t("inventory.signedOutBody")}
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="punchline-inventory-empty" role="status">
        <p>{t("inventory.loading")}</p>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="punchline-inventory-empty">
        <span className="punchline-inventory-empty-icon" aria-hidden="true">
          🎤
        </span>
        <h4>{t("inventory.none")}</h4>
        <p>
          {t("inventory.noneBody")}
        </p>
        <Link href="/catalog" className="punchline-btn-primary">
          {t("inventory.browse")}
        </Link>
      </div>
    );
  }

  const groups = groupCollectiblesByDrop(items);
  const rewardByDrop = new Map(
    (unlocks ?? []).map((g) => [g.drop.id, g.reward]),
  );

  return (
    <div className="punchline-inventory">
      {playError && (
        <p className="punchline-error" role="alert">
          {playError}
        </p>
      )}
      {groups.map((group) => (
        <div key={group.dropId} className="punchline-collect-drop">
          <div className="punchline-collect-drop-head">
            <div>
              <h5 className="punchline-collect-drop-title">
                {group.dropTitle ?? group.trackTitle ?? t("inventory.drop")}
              </h5>
              <p className="punchline-collect-drop-note">
                {[group.artistName, group.trackTitle]
                  .filter(Boolean)
                  .join(" · ")}
                {group.releaseId && (
                  <>
                    {" · "}
                    <Link
                      href={`/release/${group.releaseId}`}
                      className="punchline-inventory-release-link"
                    >
                      {t("inventory.openRelease")}
                    </Link>
                  </>
                )}
              </p>
            </div>
            <span
              className={`punchline-collect-progress ${
                group.complete ? "is-complete" : ""
              }`}
            >
              {group.complete
                ? t("setCompleteShort")
                : t("youOwn", { owned: group.items.length, total: group.momentCount })}
            </span>
          </div>

          {rewardByDrop.has(group.dropId) && (
            <div className="punchline-bonus-reveal" role="status">
              <span className="punchline-bonus-reveal-title">
                {t("bonusUnlocked")}
              </span>
              {rewardByDrop.get(group.dropId)?.message && (
                <p className="punchline-bonus-reveal-message">
                  “{rewardByDrop.get(group.dropId)!.message}”
                </p>
              )}
              {rewardByDrop.get(group.dropId)?.clipAssetUri && (
                <button
                  type="button"
                  className="punchline-btn-secondary"
                  onClick={
                    playingId === `bonus-${group.dropId}`
                      ? stopClip
                      : () => playBonusClip(group.dropId, rewardByDrop.get(group.dropId)!.clipAssetUri!)
                  }
                >
                  {playingId === `bonus-${group.dropId}` ? t("stop") : t("playBonus")}
                </button>
              )}
            </div>
          )}

          <div className="punchline-collect-grid">
            {group.items.map((item) => (
              <div key={item.id} className="punchline-collect-item">
                <PunchlineCollectibleCard
                  title={item.moment.title}
                  momentKind={item.moment.momentKind}
                  lyricText={item.moment.lyricText}
                  artworkUrl={item.moment.artworkUrl}
                  durationMs={item.moment.endMs - item.moment.startMs}
                  editionSize={item.editionSize}
                  priceCents={item.pricePaidCents}
                  rightsLabel={item.moment.rightsLabel}
                  playing={playingId === item.id}
                />
                <div className="punchline-collect-item-footer">
                  <div className="punchline-inventory-meta">
                    <span className="punchline-inventory-edition">
                      {t("inventory.edition", { editionNumber: item.editionNumber, editionSize: item.editionSize })}
                    </span>
                    {formatAcquiredAt(item.acquiredAt, t) && (
                      <span className="punchline-inventory-acquired">
                        {formatAcquiredAt(item.acquiredAt, t)}
                      </span>
                    )}
                    {item.delivery?.state === "held" && (
                      <span className="punchline-inventory-held" role="status">
                        {t("inventory.reserved", { holdDate: formatHoldDate(item.delivery.availableAt) })}
                      </span>
                    )}
                  </div>
                  <div className="punchline-collect-actions">
                    <button
                      type="button"
                      className="punchline-btn-secondary punchline-collect-play"
                      onClick={
                        playingId === item.id ? stopClip : () => playClip(item)
                      }
                      aria-label={
                        playingId === item.id
                          ? t("inventory.stopAria", { title: item.moment.title })
                          : t("inventory.playAria", { title: item.moment.title })
                      }
                    >
                      {playingId === item.id ? "■" : "▶"}
                    </button>
                    <InventoryShareButton item={item} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default PunchlineInventory;

/** Tailored share copy for an owned edition (#1917): edition number, paid vs free. */
export function inventoryShareInput(item: PunchlineCollectibleItem): CollectedMomentShareInput {
  return {
    lyricText: item.moment.lyricText,
    artistName: item.drop.artistName,
    trackTitle: item.drop.trackTitle,
    editionNumber: item.editionNumber,
    editionSize: item.editionSize,
    pricePaidCents: item.pricePaidCents,
    held: item.delivery?.state === "held",
    // Remaining supply is unknown here: the free invite stays generic.
    editionsLeft: null,
  };
}

/** Share an owned edition from the Moments tab: pride link + tailored copy. */
function InventoryShareButton({ item }: { item: PunchlineCollectibleItem }) {
  const t = useTranslations("Drops");
  const input = inventoryShareInput(item);
  const native = collectedMomentShareMessage(input, "native");
  return (
    <MomentShareButton
      momentId={item.moment.id}
      dropId={item.drop.id}
      collectibleId={item.id}
      context="inventory"
      trigger="after_collect"
      shareTitle={native.title}
      shareText={native.text}
      xText={collectedMomentShareMessage(input, "x").text}
      className="punchline-btn-secondary punchline-collect-play"
      label={t("share.share")}
    />
  );
}

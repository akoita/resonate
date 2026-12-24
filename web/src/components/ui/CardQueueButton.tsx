"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { cardQueueIsEmpty, resolveCardQueueTracks, type CardQueueTarget } from "../../lib/cardQueue";
import { useQueueActions } from "../../lib/useQueueActions";
import type { QueueFeedbackMode } from "../../lib/queueFeedback";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { AddToQueueIcon, PlayNextIcon, QueueIcon } from "./MenuIcons";
import { useToast } from "./Toast";
import { offerQueueDrag } from "../../lib/queueDrag";

/**
 * Queue a card from where it sits, without opening it or starting playback.
 *
 * Renders a small queue button for the card's artwork that opens a
 * "Play Next / Add to Queue" menu. Right-clicking (or long-pressing, where the
 * browser maps that to a context menu) anywhere on the enclosing card opens the
 * same menu at the pointer: mark the card's root element with
 * `data-card-queue` and drop this button inside it.
 *
 * Shared by every card grid and rail (catalog releases, artists and playlists;
 * the home feed, Trending Now and Top Artists), so a card is queued the same
 * way wherever it appears.
 */
export function CardQueueButton({
  target,
  className = "card-queue-btn",
}: {
  target: CardQueueTarget;
  className?: string;
}) {
  const t = useTranslations("CardQueue");
  const { queue } = useQueueActions();
  const { addToast } = useToast();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; fromButton: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const empty = cardQueueIsEmpty(target);
  // The drag listener outlives renders; read the latest target from here.
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  }, [target]);

  useEffect(() => {
    const card = buttonRef.current?.closest<HTMLElement>("[data-card-queue]");
    if (!card || empty) return;
    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      setMenu({ x: event.clientX, y: event.clientY, fromButton: false });
    };
    card.addEventListener("contextmenu", handleContextMenu);
    // Drag the card onto the Session Dock to queue it. Its tracks are fetched
    // only on drop, the same way the menu fetches them.
    const handleDragStart = (event: DragEvent) => {
      offerQueueDrag(event.dataTransfer, { title: targetRef.current.title, resolve: () => resolveCardQueueTracks(targetRef.current) });
    };
    const wasDraggable = card.getAttribute("draggable");
    card.setAttribute("draggable", "true");
    card.addEventListener("dragstart", handleDragStart);
    return () => {
      card.removeEventListener("contextmenu", handleContextMenu);
      card.removeEventListener("dragstart", handleDragStart);
      if (wasDraggable === null) card.removeAttribute("draggable");
      else card.setAttribute("draggable", wasDraggable);
    };
  }, [empty]);

  const queueCard = async (mode: QueueFeedbackMode) => {
    setBusy(true);
    try {
      const tracks = await resolveCardQueueTracks(target);
      if (tracks.length === 0) {
        addToast({
          type: "info",
          title: t("nothing"),
          message: t("noTracks", { title: target.title }),
        });
        return;
      }
      queue(tracks, mode);
    } catch (error) {
      console.error("Failed to queue card:", error);
      addToast({
        type: "error",
        title: t("failed"),
        message: t("loadFailed", { title: target.title }),
      });
    } finally {
      setBusy(false);
    }
  };

  const items: ContextMenuItem[] = [
    { label: t("playNext"), icon: <PlayNextIcon />, onClick: () => void queueCard("next") },
    { label: t("add"), icon: <AddToQueueIcon />, onClick: () => void queueCard("queue") },
  ];

  const label = t("queue", { title: target.title });

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={className}
        aria-label={label}
        title={empty ? t("noTracksTitle", { title: target.title }) : label}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        aria-busy={busy || undefined}
        disabled={empty || busy}
        // The menu closes itself on any outside mousedown; swallowing this one
        // lets a second press on the button close it instead of reopening it.
        onMouseDown={(event) => {
          if (menu) event.stopPropagation();
        }}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (menu) {
            setMenu(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu({ x: rect.left, y: rect.bottom + 6, fromButton: true });
        }}
      >
        <QueueIcon />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={items}
          onClose={() => setMenu(null)}
          openerRef={menu.fromButton ? buttonRef : undefined}
          ariaLabel={t("options", { title: target.title })}
        />
      )}
    </>
  );
}

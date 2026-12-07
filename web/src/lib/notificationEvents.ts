/**
 * In-page signal that a live notification arrived (#2662 waiting list).
 * The bell's socket already receives every notification; pages that show the
 * same data (the admin waiting list) listen for this instead of opening a
 * second socket.
 */
export const NOTIFICATION_ARRIVED_EVENT = "resonate:notification-arrived";

/** The notices an account gets when an admin decides on its catalog access (#2836). */
export const CATALOG_ACCESS_DECISION_TYPES = ["catalog_access_approved", "catalog_access_declined", "catalog_access_revoked"] as const;

export type NotificationArrivedDetail = { type: string };

export function announceNotificationArrived(type: string, target: EventTarget | null = typeof window === "undefined" ? null : window) {
  target?.dispatchEvent(new CustomEvent<NotificationArrivedDetail>(NOTIFICATION_ARRIVED_EVENT, { detail: { type } }));
}

/** Calls `onArrived` for each live notification of one of `types`. Returns the unsubscribe. */
export function onNotificationArrived(
  types: readonly string[],
  onArrived: () => void,
  target: EventTarget | null = typeof window === "undefined" ? null : window,
): () => void {
  if (!target) return () => {};
  const listener = (event: Event) => {
    const type = (event as CustomEvent<NotificationArrivedDetail>).detail?.type;
    if (type && types.includes(type)) onArrived();
  };
  target.addEventListener(NOTIFICATION_ARRIVED_EVENT, listener);
  return () => target.removeEventListener(NOTIFICATION_ARRIVED_EVENT, listener);
}

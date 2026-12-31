"use client";

import { useSyncExternalStore } from "react";
import { currentAppOffer, subscribeAppOffer, type AppOffer } from "../lib/appInstall";
import { useSurfaceEnabled } from "./useProductSurfaces";

const noOffer = () => null;

/**
 * What to offer this visitor so they can have Resonate as an app (#3117). Null inside the app, on the server, and
 * where the deployment switched the offer off.
 */
export function useAppOffer(): { offer: AppOffer | null } {
  const enabled = useSurfaceEnabled("desktopApp");
  const offer = useSyncExternalStore(subscribeAppOffer, currentAppOffer, noOffer);
  return { offer: enabled ? offer : null };
}

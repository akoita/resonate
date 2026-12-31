"use client";

import { useEffect, useState } from "react";
import { desktopBridge, desktopHas, type DesktopUpdate } from "../lib/desktopApp";

/** A newer version of the installed desktop app, or null (always, in a browser). */
export function useDesktopUpdate(): DesktopUpdate | null {
  const [update, setUpdate] = useState<DesktopUpdate | null>(null);

  useEffect(() => {
    const bridge = desktopBridge();
    if (!desktopHas("updates") || !bridge?.onUpdate) return;
    let live = true;
    const stop = bridge.onUpdate((next) => setUpdate(next));
    bridge.getUpdate?.().then(
      (current) => live && setUpdate((newer) => newer ?? current),
      () => {},
    );
    return () => {
      live = false;
      stop();
    };
  }, []);

  return update && update.status !== "none" ? update : null;
}

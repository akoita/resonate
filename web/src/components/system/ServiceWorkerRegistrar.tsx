"use client";

import { useEffect } from "react";
import { applyServiceWorker, serviceWorkerMode } from "../../lib/serviceWorker";
import { whenPageSettled } from "../../lib/pageSettle";

/**
 * Registers the offline-page service worker once the page has settled, so it
 * never competes with the first load. Mounted once in the root layout;
 * renders nothing.
 */
export function ServiceWorkerRegistrar() {
    useEffect(() => {
        if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
        const mode = serviceWorkerMode({
            NODE_ENV: process.env.NODE_ENV,
            NEXT_PUBLIC_SERVICE_WORKER: process.env.NEXT_PUBLIC_SERVICE_WORKER,
        });
        let live = true;
        void whenPageSettled().then(() => {
            if (live) void applyServiceWorker(mode, navigator.serviceWorker);
        });
        return () => {
            live = false;
        };
    }, []);
    return null;
}

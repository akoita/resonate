/**
 * Registers the app's service worker (public/sw.js): it shows an offline page
 * when a page cannot load and keeps hashed build assets for a faster start.
 * It never caches API answers or audio.
 *
 * Production builds only, so `next dev` keeps working without a stale worker.
 * Setting NEXT_PUBLIC_SERVICE_WORKER=off at build time turns it off and
 * removes a worker that an earlier build installed.
 */

export const SERVICE_WORKER_URL = "/sw.js";

export type ServiceWorkerMode = "register" | "unregister" | "skip";

export function serviceWorkerMode(env: { NODE_ENV?: string; NEXT_PUBLIC_SERVICE_WORKER?: string }): ServiceWorkerMode {
    if (env.NEXT_PUBLIC_SERVICE_WORKER?.trim().toLowerCase() === "off") return "unregister";
    return env.NODE_ENV === "production" ? "register" : "skip";
}

type ServiceWorkerHost = Pick<ServiceWorkerContainer, "register" | "getRegistrations">;

export async function applyServiceWorker(
    mode: ServiceWorkerMode,
    container: ServiceWorkerHost | undefined,
): Promise<void> {
    if (!container || mode === "skip") return;
    try {
        if (mode === "unregister") {
            const registrations = await container.getRegistrations();
            await Promise.all(
                registrations
                    .filter((registration) =>
                        (registration.active ?? registration.waiting ?? registration.installing)?.scriptURL.endsWith(
                            SERVICE_WORKER_URL,
                        ),
                    )
                    .map((registration) => registration.unregister()),
            );
            return;
        }
        await container.register(SERVICE_WORKER_URL, { scope: "/", updateViaCache: "none" });
    } catch (error) {
        // The app works without the worker; it only loses the offline page.
        console.warn("Service worker setup failed:", error);
    }
}

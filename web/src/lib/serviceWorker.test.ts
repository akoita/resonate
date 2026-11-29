import { describe, expect, it, vi } from "vitest";
import { SERVICE_WORKER_URL, applyServiceWorker, serviceWorkerMode } from "./serviceWorker";

describe("serviceWorkerMode", () => {
    it("registers in production builds only", () => {
        expect(serviceWorkerMode({ NODE_ENV: "production" })).toBe("register");
        expect(serviceWorkerMode({ NODE_ENV: "development" })).toBe("skip");
        expect(serviceWorkerMode({ NODE_ENV: "test" })).toBe("skip");
    });

    it("turns off and unregisters with the kill switch", () => {
        expect(serviceWorkerMode({ NODE_ENV: "production", NEXT_PUBLIC_SERVICE_WORKER: " OFF " })).toBe("unregister");
        expect(serviceWorkerMode({ NODE_ENV: "development", NEXT_PUBLIC_SERVICE_WORKER: "off" })).toBe("unregister");
    });
});

describe("applyServiceWorker", () => {
    function container(scriptURLs: string[] = []) {
        const unregisters = scriptURLs.map(() => vi.fn().mockResolvedValue(true));
        return {
            register: vi.fn().mockResolvedValue({}),
            getRegistrations: vi.fn().mockResolvedValue(
                scriptURLs.map((scriptURL, index) => ({ active: { scriptURL }, unregister: unregisters[index] })),
            ),
            unregisters,
        };
    }

    it("registers the worker at the root scope, bypassing the HTTP cache for updates", async () => {
        const host = container();
        await applyServiceWorker("register", host as unknown as ServiceWorkerContainer);
        expect(host.register).toHaveBeenCalledWith(SERVICE_WORKER_URL, { scope: "/", updateViaCache: "none" });
    });

    it("removes a worker that is still installing", async () => {
        const unregister = vi.fn().mockResolvedValue(true);
        const host = {
            register: vi.fn(),
            getRegistrations: vi.fn().mockResolvedValue([
                { active: null, waiting: null, installing: { scriptURL: "https://app.example/sw.js" }, unregister },
            ]),
        };
        await applyServiceWorker("unregister", host as unknown as ServiceWorkerContainer);
        expect(unregister).toHaveBeenCalledOnce();
    });

    it("removes only this app's worker when switched off", async () => {
        const host = container(["https://app.example/sw.js", "https://app.example/other-worker.js"]);
        await applyServiceWorker("unregister", host as unknown as ServiceWorkerContainer);
        expect(host.register).not.toHaveBeenCalled();
        expect(host.unregisters[0]).toHaveBeenCalledOnce();
        expect(host.unregisters[1]).not.toHaveBeenCalled();
    });

    it("does nothing when skipped or unsupported, and never throws", async () => {
        const host = container();
        await applyServiceWorker("skip", host as unknown as ServiceWorkerContainer);
        expect(host.register).not.toHaveBeenCalled();
        await expect(applyServiceWorker("register", undefined)).resolves.toBeUndefined();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        host.register.mockRejectedValueOnce(new Error("SecurityError"));
        await expect(applyServiceWorker("register", host as unknown as ServiceWorkerContainer)).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});

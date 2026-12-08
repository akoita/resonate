/**
 * Node half of the hosted-signer check (#2876): drives a headless browser that
 * holds a provider-hosted signer, and hands the spike a viem account whose
 * signatures come from that provider. Sign-in to the provider uses a passkey
 * on a virtual authenticator, so no mailbox is needed.
 *
 * The page is served on the app's own origin through request interception, so
 * the provider sees the same origin and passkey domain as the real app.
 * Throwaway test code: never use it with real keys.
 */
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { toAccount } from "viem/accounts";
import { privateKeyToAccount } from "viem/accounts";
import type { Address, Hex, LocalAccount } from "viem";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };
type Call = { path: string; status: number };

export type HostedSigner = {
  account: LocalAccount;
  /** Provider calls seen so far (path and status only). */
  calls: Call[];
  /** Cuts or restores the page's access to the provider, to simulate an outage. */
  setOutage(on: boolean): Promise<void>;
  /** Exports the key in the provider's frame and returns only what it controls. */
  exportedAddress(): Promise<{ address: Address; signsAlone: boolean }>;
  logout(): Promise<Outcome<boolean>>;
  /** One provider read made in the page, with the request it sent. */
  captureRead(kind: "authenticators" | "wallet"): Promise<
    Outcome<{ captured?: { url: string; method: string; headers: Record<string, string> }; body: unknown; tokenParts: number; stamperType: string }>
  >;
  signRaw(hash: Hex): Promise<Outcome<Hex>>;
  close(): Promise<void>;
};

const PROVIDER_HOSTS = /(^|\.)zerodev\.app$|(^|\.)turnkey\.com$/;

async function bundle(): Promise<string> {
  const here = dirname(fileURLToPath(import.meta.url));
  const result = await build({
    entryPoints: [join(here, "page_entry.ts")],
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: "es2022",
    logLevel: "silent",
  });
  return result.outputFiles[0].text;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call<T>(page: Page, method: string, arg?: any): Promise<Outcome<T>> {
  return page.evaluate(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ([m, a]) => (window as any).hostedSigner[m as string](a),
    [method, arg] as const,
  ) as Promise<Outcome<T>>;
}

function unwrap<T>(outcome: Outcome<T>, what: string): T {
  if (!outcome.ok) throw new Error(`${what}: ${outcome.error}`);
  return outcome.value;
}

export async function createHostedSigner(options: { projectId: string; origin: string }): Promise<HostedSigner> {
  const script = await bundle();
  const pageUrl = `${options.origin.replace(/\/$/, "")}/__hosted-signer-check`;
  const browser: Browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  const calls: Call[] = [];
  let outage = false;

  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.href === pageUrl) {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta charset="utf-8"><title>check</title><div id="export-container"></div><script>${script.replace(/<\/script/g, "<\\/script")}</script>`,
      });
    }
    if (outage && PROVIDER_HOSTS.test(url.hostname)) return route.abort("connectionfailed");
    return route.continue();
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (PROVIDER_HOSTS.test(url.hostname)) {
      // Project and organization ids are deployment values: keep them out of the log.
      calls.push({ path: `${url.hostname}${url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")}`, status: response.status() });
    }
  });

  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await page.goto(pageUrl);
  unwrap(await call<boolean>(page, "init", options.projectId), "start the hosted wallet");
  const address = unwrap(await call<Address>(page, "register"), "create the hosted signer") as Address;

  const account = toAccount({
    address,
    async signMessage({ message }) {
      const payload =
        typeof message === "string"
          ? message
          : { raw: (typeof message.raw === "string" ? message.raw : `0x${Buffer.from(message.raw).toString("hex")}`) as Hex };
      return unwrap(await call<Hex>(page, "signMessage", payload), "hosted signMessage");
    },
    async signTypedData(typedData) {
      return unwrap(await call<Hex>(page, "signTypedData", typedData), "hosted signTypedData");
    },
    async signTransaction() {
      throw new Error("hosted signTransaction is not part of this check");
    },
  });

  return {
    account,
    calls,
    async setOutage(on) {
      outage = on;
    },
    signRaw: (hash) => call<Hex>(page, "signMessage", { raw: hash }),
    logout: () => call<boolean>(page, "logout"),
    captureRead: (kind) => call(page, "captureRead", { kind, projectId: options.projectId }),
    async exportedAddress() {
      unwrap(await call<boolean>(page, "exportKey"), "export the key");
      const frame = page.frames().find((f) => /turnkey\.com/.test(f.url()));
      if (!frame) throw new Error("export frame not found");
      let key: string | undefined;
      for (let attempt = 0; attempt < 20 && !key; attempt++) {
        const text = await frame.evaluate(() => document.body.innerText).catch(() => "");
        key = text.match(/\b(?:0x)?[0-9a-fA-F]{64}\b/)?.[0];
        if (!key) await page.waitForTimeout(500);
      }
      if (!key) throw new Error("the export frame showed no key");
      // The key stays in this process and is never printed.
      const restored = privateKeyToAccount((key.startsWith("0x") ? key : `0x${key}`) as Hex);
      const probe = await restored.signMessage({ message: "restored outside the provider" });
      return { address: restored.address, signsAlone: probe.length === 132 };
    },
    async close() {
      await browser.close();
    },
  };
}

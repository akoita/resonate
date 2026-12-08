/**
 * Browser half of the hosted-signer check (#2876). Bundled with esbuild and
 * served to a headless browser by `hosted_signer.ts`. Throwaway test code.
 */
import { createIframeStamper, createZeroDevWallet, exportPrivateKey, type ZeroDevWalletSDK } from "@zerodev/wallet-core";

type Account = Awaited<ReturnType<ZeroDevWalletSDK["toAccount"]>>;
let sdk: ZeroDevWalletSDK | undefined;
let account: Account | undefined;

function need<T>(value: T | undefined, what: string): T {
  if (!value) throw new Error(`${what} not ready`);
  return value;
}

/** Errors cross the page boundary as plain text; never include tokens. */
async function guarded<T>(run: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    const e = error as { message?: string; status?: number; url?: string };
    // Project and organization ids are deployment values: keep them out of the log.
    const where = e.url ? ` at ${new URL(e.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")}` : "";
    return { ok: false, error: `${e.message ?? String(error)}${where}`.slice(0, 500) };
  }
}

const api = {
  init: (projectId: string) =>
    guarded(async () => {
      sdk = await createZeroDevWallet({ projectId, rpId: window.location.hostname });
      return true;
    }),
  register: () =>
    guarded(async () => {
      const wallet = need(sdk, "wallet");
      await wallet.auth({ type: "passkey", mode: "register" });
      account = await wallet.toAccount();
      return account.address;
    }),
  login: () =>
    guarded(async () => {
      const wallet = need(sdk, "wallet");
      await wallet.auth({ type: "passkey", mode: "login" });
      account = await wallet.toAccount();
      return account.address;
    }),
  signMessage: (message: string | { raw: `0x${string}` }) => guarded(() => need(account, "account").signMessage({ message })),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signTypedData: (typedData: any) => guarded(() => need(account, "account").signTypedData(typedData)),
  logout: () => guarded(() => need(sdk, "wallet").logout()),
  /**
   * Makes one provider read as the signed-in person and hands back the exact
   * request (URL and headers), so the Node side can try sending it again from
   * outside the browser, the way a server would.
   */
  captureRead: (input: { kind: "authenticators" | "wallet"; projectId: string }) =>
    guarded(async () => {
      const wallet = need(sdk, "wallet");
      const session = await wallet.getSession();
      if (!session) throw new Error("no session");
      const original = window.fetch;
      let captured: { url: string; method: string; headers: Record<string, string> } | undefined;
      window.fetch = async (request: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof request === "string" ? request : request instanceof URL ? request.href : request.url;
        const headers: Record<string, string> = {};
        new Headers(init?.headers ?? (request instanceof Request ? request.headers : undefined)).forEach((v, k) => (headers[k] = v));
        captured = { url, method: init?.method ?? "GET", headers };
        return original(request, init);
      };
      try {
        const args = { projectId: input.projectId, token: session.token };
        const body =
          input.kind === "authenticators"
            ? await wallet.client.getAuthenticators({ ...args, subOrganizationId: session.organizationId })
            : await wallet.client.getUserWallet({ ...args, organizationId: session.organizationId });
        return { captured, body: body as unknown, tokenParts: session.token.split(".").length, stamperType: session.stamperType };
      } finally {
        window.fetch = original;
      }
    }),
  /** Shows the private key inside the provider's own frame; this page never sees it. */
  exportKey: () =>
    guarded(async () => {
      const container = document.getElementById("export-container");
      const stamper = await createIframeStamper({
        iframeUrl: "https://export.turnkey.com",
        iframeContainer: container,
        iframeElementId: "export-iframe",
      });
      const targetPublicKey = await stamper.init();
      const { exportBundle, organizationId } = await exportPrivateKey({ wallet: need(sdk, "wallet"), targetPublicKey });
      return stamper.injectKeyExportBundle(exportBundle, organizationId, "Hexadecimal");
    }),
};

(window as unknown as { hostedSigner: typeof api }).hostedSigner = api;

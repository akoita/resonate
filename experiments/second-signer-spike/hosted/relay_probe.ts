/**
 * Throwaway probe (#2876): can a server learn, from the provider itself, which
 * email a signed-in session belongs to? The page makes one provider read and
 * hands over the request; this process sends it again from outside the
 * browser in several forms and reports only status codes and the shape of the
 * answers. No token, stamp, id or address is printed.
 */
import { createHostedSigner } from "./hosted_signer";

const projectId = process.env.HOSTED_PROJECT_ID ?? "";
const origin = "https://staging.resonate.pydes.xyz";

function note(title: string, text: string) {
  console.log(`::notice title=${title}::${text.replace(/\n/g, " ").slice(0, 900)}`);
}

/** Keys and value kinds only. */
function shape(value: unknown, depth = 0): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return `[${value.length}${value.length && depth < 3 ? `: ${shape(value[0], depth + 1)}` : ""}]`;
  if (typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).map(([k, v]) => `${k}:${depth < 3 ? shape(v, depth + 1) : "…"}`).join(", ")}}`;
  }
  return typeof value;
}

async function replay(label: string, url: string, headers: Record<string, string>) {
  try {
    const response = await fetch(url, { headers });
    const text = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    const detail = response.ok ? shape(parsed) : text.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id").slice(0, 160);
    return `${label}: ${response.status} ${detail}`;
  } catch (error) {
    return `${label}: failed ${(error as Error).message}`;
  }
}

async function main() {
  if (!projectId) throw new Error("HOSTED_PROJECT_ID missing");
  const hosted = await createHostedSigner({ projectId, origin });
  try {
    for (const kind of ["authenticators", "wallet"] as const) {
      const outcome = await hosted.captureRead(kind);
      if (!outcome.ok) {
        note(`relay ${kind}`, `page read failed: ${outcome.error}`);
        continue;
      }
      const { captured, body, tokenParts, stamperType } = outcome.value;
      note(`relay ${kind} page`, `in page: ok, body ${shape(body)}; session token parts ${tokenParts}; stamper ${stamperType}; header names: ${captured ? Object.keys(captured.headers).join(",") : "none"}; method ${captured?.method}; path ${captured ? new URL(captured.url).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id") : "-"}`);
      if (!captured) continue;
      const all = captured.headers;
      const bearerOnly: Record<string, string> = {};
      for (const [k, v] of Object.entries(all)) if (k.toLowerCase() === "authorization") bearerOnly[k] = v;
      const results = [
        await replay("all headers + app origin", captured.url, { ...all, origin }),
        await replay("all headers, no origin", captured.url, all),
        await replay("bearer only + app origin", captured.url, { ...bearerOnly, origin }),
        await replay("no auth + app origin", captured.url, { origin }),
      ];
      await new Promise((done) => setTimeout(done, 20_000));
      results.push(await replay("same stamped request 20 s later", captured.url, { ...all, origin }));
      await new Promise((done) => setTimeout(done, 70_000));
      results.push(await replay("same stamped request 90 s later", captured.url, { ...all, origin }));
      note(`relay ${kind} server`, results.join(" | "));
    }
  } finally {
    await hosted.close();
  }
}

main().catch((error) => {
  console.log(`::error title=relay probe failed::${String((error as Error).message).slice(0, 600)}`);
  process.exit(1);
});

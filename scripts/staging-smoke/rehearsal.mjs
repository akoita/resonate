// Staging rehearsal (#2672): walks the path an invited artist and an invited
// listener take, against the real staging deployment, with throwaway test
// accounts, and cleans up after itself.
//
//   operator  -> creates a one-use artist invite and a one-use listener invite
//   artist    -> signs up with the invite, creates a profile, accepts the
//                participation agreement, uploads a short generated tune
//                (rights-clean), waits for processing
//   listener  -> signs up with the invite, streams the track
//   listener  -> starts and stops an AI DJ session
//   artist    -> asks to remix their own track (no AI render, no cost)
//   visitor   -> signed out: reads the release, files a rights report and a
//                support request
//   cleanup   -> operator rejects the report, artist withdraws the release
//
// Each step prints `[rehearsal] <step> OK`; the first failure prints
// `SMOKE_FAIL <step>: <reason>` and exits non-zero. Nothing here moves money.
//
// Environment:
//   API_BASE                  required  staging API base URL
//   SMOKE_WALLET_PRIVATE_KEY  required  operator EOA (in OPERATOR_ADDRESSES)
//   CHAIN_ID                  optional  chain the API verifies on (default 84532)
//   PROCESSING_TIMEOUT_S      optional  wait for the upload to be ready (default 900)
//   KEEP_RELEASE              optional  "true" leaves the release up for a look
import { createWalletClient, http } from "viem";
import { baseSepolia } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { RUN_ID, SmokeError, authHeaders, createRun, failAndExit, fetchJson, int, missingSeparatedStems, req, sleep } from "./lib.mjs";

const API_BASE = req("API_BASE").replace(/\/$/, "");
const CHAIN_ID = int("CHAIN_ID", 84532);
const PROCESSING_TIMEOUT_S = int("PROCESSING_TIMEOUT_S", 900);
const KEEP_RELEASE = process.env.KEEP_RELEASE === "true";
const run = createRun("rehearsal");
const tag = `rehearsal-${RUN_ID}`;
const summary = [];

async function step(name, fn) {
  const since = Date.now();
  try {
    const result = await fn();
    run.ok(name, since, typeof result === "string" ? result : undefined);
    summary.push({ step: name, ok: true, ms: Date.now() - since, note: typeof result === "string" ? result : "" });
    return result;
  } catch (err) {
    summary.push({ step: name, ok: false, ms: Date.now() - since, note: err.message });
    throw err instanceof SmokeError ? err : new SmokeError(name, err.message);
  }
}

/** An admin step-up proof: the operator signs a fresh server challenge. */
async function stepUpProof(operatorKey, token, stepName) {
  const account = privateKeyToAccount(operatorKey);
  const wallet = createWalletClient({ account, chain: baseSepolia, transport: http("http://127.0.0.1:0") });
  const challenge = await fetchJson(`${API_BASE}/admin/step-up/challenge`, { method: "POST", headers: authHeaders(token) }, stepName);
  const signature = await wallet.signMessage({ account, message: challenge.message });
  const proof = await fetchJson(`${API_BASE}/admin/step-up/verify`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ address: challenge.address, signature, challengeToken: challenge.challengeToken }),
  }, stepName);
  if (!proof.proof) throw new SmokeError(stepName, "step-up returned no proof");
  return proof.proof;
}

/** Sign in the way the web client does; returns the session token. */
async function signIn(privateKey, { role, inviteCode } = {}, stepName) {
  const account = privateKeyToAccount(privateKey);
  const wallet = createWalletClient({ account, chain: baseSepolia, transport: http("http://127.0.0.1:0") });
  const { nonce } = await fetchJson(`${API_BASE}/auth/nonce`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address: account.address }),
  }, stepName);
  const message = `Resonate Sign-In\nAddress: ${account.address}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
  const signature = await wallet.signMessage({ account, message });
  const result = await fetchJson(`${API_BASE}/auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: account.address,
      message,
      signature,
      chainId: CHAIN_ID,
      ...(role ? { role } : {}),
      ...(inviteCode ? { inviteCode } : {}),
    }),
  }, stepName);
  if (!result.accessToken) throw new SmokeError(stepName, `sign-in refused: ${JSON.stringify(result)}`);
  return { token: result.accessToken, address: account.address };
}

/**
 * A 6-second run of random notes as 16-bit mono WAV: original, so
 * rights-clean, and different on every run, because the platform refuses an
 * upload that matches audio it already holds (a withdrawn rehearsal included).
 */
function toneWav(seconds = 6, rate = 44100) {
  const samples = seconds * rate;
  const noteLength = Math.floor(rate / 4);
  const notes = Array.from({ length: Math.ceil(samples / noteLength) }, () =>
    220 * 2 ** (Math.floor(Math.random() * 36) / 12),
  );
  const data = Buffer.alloc(samples * 2);
  let phase = 0;
  for (let i = 0; i < samples; i++) {
    const fade = Math.min(1, i / 2000, (samples - i) / 2000);
    phase += (2 * Math.PI * notes[Math.floor(i / noteLength)]) / rate;
    data.writeInt16LE(Math.round(Math.sin(phase) * 12000 * fade), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

async function rawFetch(url, init, stepName) {
  try {
    return await fetch(url, init);
  } catch (err) {
    throw new SmokeError(stepName, `request to ${url} failed: ${err.message}`);
  }
}

const ctx = {};

async function withdrawRelease(stepName) {
  await fetchJson(`${API_BASE}/catalog/me/releases/${ctx.upload.releaseId}/withdraw`, {
    method: "POST",
    headers: authHeaders(ctx.artist.token),
    body: JSON.stringify({ reason: `Staging rehearsal ${RUN_ID}` }),
  }, stepName);
  ctx.withdrawn = true;
}

async function main() {
  const operatorKey = req("SMOKE_WALLET_PRIVATE_KEY");

  ctx.operator = await step("operator sign-in", async () => {
    const op = await signIn(operatorKey, { role: "operator" }, "operator sign-in");
    return op;
  });

  ctx.invites = await step("create invites", async () => {
    const create = (role) => fetchJson(`${API_BASE}/admin/invitations`, {
      method: "POST",
      headers: authHeaders(ctx.operator.token),
      body: JSON.stringify({ role, maxUses: 1, expiresInDays: 1 }),
    }, "create invites");
    const [artist, listener] = await Promise.all([create("artist"), create("listener")]);
    if (!artist.code || !listener.code) throw new Error("invitation create returned no code");
    return { artist, listener };
  });

  ctx.artist = await step("artist sign-up with invite", () =>
    signIn(generatePrivateKey(), { inviteCode: ctx.invites.artist.code }, "artist sign-up with invite"));

  ctx.profile = await step("artist profile", async () => {
    const profile = await fetchJson(`${API_BASE}/artists`, {
      method: "POST",
      headers: authHeaders(ctx.artist.token),
      body: JSON.stringify({ displayName: `Rehearsal ${RUN_ID}`, payoutAddress: ctx.artist.address }),
    }, "artist profile");
    if (!profile.id) throw new Error(`no artist id: ${JSON.stringify(profile).slice(0, 200)}`);
    return profile;
  });

  await step("participation agreement", async () => {
    const agreement = await fetchJson(`${API_BASE}/participation/agreement`, {}, "participation agreement");
    if (agreement.available === false) return "agreement not available on this deployment (skipped)";
    await fetchJson(`${API_BASE}/artists/${ctx.profile.id}/participation/accept`, {
      method: "POST",
      headers: authHeaders(ctx.artist.token),
      body: JSON.stringify({
        version: agreement.version,
        textHash: agreement.textHash,
        choices: { remixConsent: "allowed", aiRemixApproval: "required", aiSourceUse: "disabled", stemListing: "disabled" },
      }),
    }, "participation agreement");
    return `version ${agreement.version}`;
  });

  ctx.upload = await step("upload a release", async () => {
    const form = new FormData();
    form.append("artistId", ctx.profile.id);
    form.append("metadata", JSON.stringify({
      type: "single",
      title: `Rehearsal tone ${RUN_ID}`,
      primaryArtist: `Rehearsal ${RUN_ID}`,
      artistCredits: [{ role: "main", displayName: `Rehearsal ${RUN_ID}` }],
      genre: "Electronic",
      tracks: [{ title: `Rehearsal tone ${RUN_ID}`, explicit: false, featuredArtists: [], aiDisclosure: { level: "none", facets: [] } }],
    }));
    form.append("files", new Blob([toneWav()], { type: "audio/wav" }), `${tag}.wav`);
    const res = await rawFetch(`${API_BASE}/ingestion/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ctx.artist.token}` },
      body: form,
    }, "upload a release");
    const text = await res.text();
    if (!res.ok) throw new Error(`POST /ingestion/upload -> ${res.status}: ${text.slice(0, 300)}`);
    const body = JSON.parse(text);
    if (!body.releaseId) throw new Error(`no releaseId: ${text.slice(0, 200)}`);
    return body;
  });

  ctx.release = await step("processing finishes", async () => {
    const deadline = Date.now() + PROCESSING_TIMEOUT_S * 1000;
    let last;
    while (Date.now() < deadline) {
      last = await fetchJson(`${API_BASE}/catalog/me/releases/${ctx.upload.releaseId}`, {
        headers: authHeaders(ctx.artist.token),
      }, "processing finishes");
      if (["ready", "published"].includes(last.status)) return last;
      if (["failed", "rejected", "error"].includes(last.status)) {
        throw new Error(`release ended ${last.status}: ${last.processingError ?? ""}`);
      }
      await sleep(15000);
    }
    throw new Error(`still ${last?.status} after ${PROCESSING_TIMEOUT_S}s`);
  });
  const track = ctx.release.tracks?.[0];
  if (!track?.id) throw new SmokeError("processing finishes", "ready release has no track");

  await step("visitor reads the release", async () => {
    const release = await fetchJson(`${API_BASE}/catalog/releases/${ctx.upload.releaseId}`, {}, "visitor reads the release");
    // Encrypted stems keep their location by design (public_stem_uri.ts): the
    // bytes there are ciphertext, and the purchase flow needs it.
    const text = JSON.stringify(release, (_, value) => (value?.isEncrypted === true ? { ...value, uri: undefined } : value));
    if (/storage\.googleapis\.com|gs:\/\//.test(text)) throw new Error("public release JSON exposes a storage address");
    return release.status;
  });

  ctx.listener = await step("listener sign-up with invite", () =>
    signIn(generatePrivateKey(), { inviteCode: ctx.invites.listener.code }, "listener sign-up with invite"));

  await step("listener streams the track", async () => {
    const url = `${API_BASE}/catalog/releases/${ctx.upload.releaseId}/tracks/${track.id}/stream`;
    for (let attempt = 0; attempt < 20; attempt++) {
      const res = await rawFetch(url, { headers: { Authorization: `Bearer ${ctx.listener.token}`, Range: "bytes=0-65535" } }, "listener streams the track");
      if (res.status === 503) {
        await sleep(Math.min(30, Number(res.headers.get("retry-after")) || 10) * 1000);
        continue;
      }
      if (res.status !== 200 && res.status !== 206) throw new Error(`stream answered ${res.status}`);
      const bytes = (await res.arrayBuffer()).byteLength;
      if (bytes === 0) throw new Error("stream returned no audio");
      return `${res.status}, ${bytes} bytes, ${res.headers.get("content-type")}`;
    }
    throw new Error("stream rendition never became ready");
  });

  await step("artist plays their own track", async () => {
    const url = `${API_BASE}/catalog/me/releases/${ctx.upload.releaseId}/tracks/${track.id}/stream`;
    const res = await rawFetch(url, { headers: { Authorization: `Bearer ${ctx.artist.token}`, Range: "bytes=0-65535" } }, "artist plays their own track");
    if (res.status !== 200 && res.status !== 206) throw new Error(`owner stream answered ${res.status}`);
    const bytes = (await res.arrayBuffer()).byteLength;
    if (bytes === 0) throw new Error("owner stream returned no audio");
    // The owner's JSON still names archive locations; count them so a change
    // that starts handing them to the browser shows up here.
    const storageRefs = (JSON.stringify(ctx.release).match(/https:\/\/storage\.googleapis\.com\//g) ?? []).length;
    return `${res.status}, ${bytes} bytes; ${storageRefs} storage locations in the owner's JSON`;
  });

  await step("stems play through the backend", async () => {
    const release = await fetchJson(`${API_BASE}/catalog/releases/${ctx.upload.releaseId}`, {}, "stems play through the backend");
    const stems = (release.tracks ?? []).flatMap((t) => t.stems ?? []).filter((s) => typeof s.uri === "string" && s.uri.startsWith("/"));
    if (stems.length === 0) throw new Error("public release lists no playable stem");
    // The original alone is not enough: it plays even when separation stored nothing.
    const missing = missingSeparatedStems(release);
    if (missing.length > 0) throw new Error(`public release lacks separated stems: ${missing.join(", ")}`);
    const results = [];
    for (const stem of stems) {
      let status = 0;
      for (let attempt = 0; attempt < 10; attempt++) {
        const res = await rawFetch(`${API_BASE}${stem.uri}`, { headers: { Range: "bytes=0-1023" } }, "stems play through the backend");
        status = res.status;
        await res.arrayBuffer();
        if (status !== 503) break;
        await sleep(Math.min(30, Number(res.headers.get("retry-after")) || 10) * 1000);
      }
      if (status !== 200 && status !== 206) throw new Error(`${stem.type} stem answered ${status}`);
      results.push(`${stem.type} ${status}`);
    }
    return results.join(", ");
  });

  await step("listener starts the AI DJ", async () => {
    const call = (path, body) => fetchJson(`${API_BASE}/agents/config${path}`, {
      method: "POST",
      headers: authHeaders(ctx.listener.token),
      body: JSON.stringify(body),
    }, "listener starts the AI DJ");
    await call("", { name: "Rehearsal DJ", vibes: ["Chill"], monthlyCapUsd: 1 });
    const session = await call("/session", {});
    if (session.status !== "started" || session.failed) throw new Error(`session did not start: ${JSON.stringify(session).slice(0, 200)}`);
    await call("/session/stop", {});
    return `${session.firstTrackIds.length} first picks${session.refining ? ", more on the way" : ""}`;
  });

  await step("artist asks to remix their track", async () => {
    const name = "artist asks to remix their track";
    const headers = authHeaders(ctx.artist.token);
    const eligibility = await fetchJson(`${API_BASE}/remix/eligibility?trackId=${track.id}`, { headers }, name);
    if (!eligibility.allowed) {
      // A new artist's upload starts under monitoring, which closes remixing.
      const codes = eligibility.reasons.map((reason) => reason.code);
      if (codes.join() !== "source_under_monitoring") throw new Error(`refused for ${codes.join(", ")}`);
      return "refused while the new upload is under monitoring, as expected";
    }
    const stemIds = track.stems.filter((stem) => stem.type !== "original").slice(0, 2).map((stem) => stem.id);
    const project = await fetchJson(`${API_BASE}/remix/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ sourceTrackId: track.id, stemIds, title: `Rehearsal remix ${RUN_ID}` }),
    }, name);
    const opened = await fetchJson(`${API_BASE}/remix/projects/${project.id}`, { headers }, name);
    if (opened.id !== project.id) throw new Error("the remix project could not be opened again");
    return `project created with ${stemIds.length} stems`;
  });

  ctx.report = await step("visitor files a rights report", async () => {
    const report = await fetchJson(`${API_BASE}/api/dmca/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trackId: track.id,
        claimantName: "Staging rehearsal",
        claimantCapacity: "rights_holder",
        claimantEmail: "rehearsal@resonate.invalid",
        originalWorkUrl: "https://resonate.invalid/rehearsal",
        contentLocation: `${API_BASE}/catalog/releases/${ctx.upload.releaseId}`,
        category: "copyright",
        reason: `Automated staging rehearsal ${RUN_ID}; reject.`,
        goodFaith: true,
      }),
    }, "visitor files a rights report");
    return report;
  });

  await step("visitor asks for support", async () => {
    await fetchJson(`${API_BASE}/support/requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: "other", message: `Automated staging rehearsal ${RUN_ID}; no reply needed.`, email: "rehearsal@resonate.invalid" }),
    }, "visitor asks for support");
  });

  await step("cleanup", async () => {
    const notes = [];
    const reportId = ctx.report?.id ?? ctx.report?.reportId;
    if (reportId) {
      const proof = await stepUpProof(operatorKey, ctx.operator.token, "cleanup");
      await fetchJson(`${API_BASE}/api/dmca/${reportId}/resolve`, {
        method: "PATCH",
        headers: { ...authHeaders(ctx.operator.token), "X-Admin-Step-Up": proof },
        body: JSON.stringify({ outcome: "rejected", statementOfReasons: "Automated staging rehearsal." }),
      }, "cleanup").then(() => notes.push("report rejected"), (err) => notes.push(`report left open (${err.message})`));
    }
    if (!KEEP_RELEASE) {
      await withdrawRelease("cleanup");
      notes.push("release withdrawn");
    }
    return notes.join(", ");
  });
}

function writeSummary(ok) {
  const lines = [`## Staging rehearsal ${ok ? "passed" : "failed"}`, "", "| Step | Result | Time | Note |", "| --- | --- | --- | --- |"];
  for (const s of summary) lines.push(`| ${s.step} | ${s.ok ? "OK" : "FAILED"} | ${s.ms} ms | ${String(s.note).replace(/\|/g, "/").slice(0, 200)} |`);
  const text = lines.join("\n") + "\n";
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    import("node:fs").then(({ appendFileSync }) => appendFileSync(process.env.GITHUB_STEP_SUMMARY, text));
  }
}

main().then(() => writeSummary(true), async (err) => {
  // The artist's key lives only in this run, so nobody can withdraw later.
  if (ctx.upload && !ctx.withdrawn && !KEEP_RELEASE) {
    await step("withdraw after a failure", () => withdrawRelease("withdraw after a failure")).catch(() => {});
  }
  writeSummary(false);
  failAndExit(err);
});

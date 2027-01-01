import sharp from "sharp";
import { CURRENT_COVER, COVER_WIDTHS, type CoverWidth } from "./coverUrl";
import { serverBackendBase } from "./momentShare";

/** Server only: a public release's cover, resized for lists. */

const FETCH_TIMEOUT_MS = 8_000;
/** Same limits as the image optimizer in next.config.js: 4096 pixels square, one at a time. */
const MAX_INPUT_PIXELS = 4096 * 4096;
const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_KEPT_BYTES = 16 * 1024 * 1024;
const TYPES = /^image\/(?:jpeg|png|webp|avif)\b/;

type Resized = { etag: string; sourceEtag: string; body: Buffer<ArrayBuffer> };

/** Resized covers, oldest use first. Never sent without asking the API first. */
const kept = new Map<string, Resized>();
let keptBytes = 0;
let turn: Promise<unknown> = Promise.resolve();

function forget(key: string) {
  keptBytes -= kept.get(key)?.body.byteLength ?? 0;
  kept.delete(key);
}

function keep(key: string, cover: Resized) {
  forget(key);
  kept.set(key, cover);
  keptBytes += cover.body.byteLength;
  for (const oldest of kept.keys()) {
    if (keptBytes <= MAX_KEPT_BYTES) break;
    forget(oldest);
  }
}

/** One cover at a time, so a page of large covers can't fill the server's memory. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const result = turn.then(work);
  turn = result.catch(() => undefined);
  return result;
}

export function parseCoverRequest(id: string, version: string, width: string) {
  const size = COVER_WIDTHS.find((known) => String(known) === width);
  if (!size || !/^[\w-]{1,128}$/.test(id) || (version !== CURRENT_COVER && !/^v[1-9]\d{0,8}$/.test(version))) return null;
  return { id, version, width: size };
}

/**
 * The cover, or the status that says why not. The API is asked every time, so
 * a cover that was replaced, or whose release was withdrawn, is gone here at
 * the same moment. An unchanged one costs a 304 and no resizing.
 */
export async function resizedCoverFor(
  { id, version, width }: { id: string; version: string; width: CoverWidth },
): Promise<Resized | { status: number }> {
  const key = `${id}/${version}/${width}`;
  const known = kept.get(key);
  const path = `/catalog/releases/${id}/artwork${version === CURRENT_COVER ? "" : `/${version}`}`;
  let response: Response;
  try {
    response = await fetch(`${serverBackendBase()}${path}`, {
      cache: "no-store",
      redirect: "error",
      headers: known ? { "If-None-Match": known.sourceEtag } : {},
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return { status: 502 };
  }
  if (known && response.status === 304) {
    // Most recently used goes last.
    if (kept.get(key) === known) {
      kept.delete(key);
      kept.set(key, known);
    }
    return known;
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 404) forget(key);
    return { status: response.status === 404 ? 404 : 502 };
  }
  if (!TYPES.test(response.headers.get("content-type") ?? "") || Number(response.headers.get("content-length") ?? 0) > MAX_INPUT_BYTES) {
    await response.body?.cancel();
    return { status: 415 };
  }
  const sourceEtag = response.headers.get("etag");
  return inTurn(async () => {
    try {
      // Resized for someone else while this one waited.
      const ready = kept.get(key);
      if (sourceEtag && ready?.sourceEtag === sourceEtag) {
        await response.body?.cancel();
        return ready;
      }
      const source = Buffer.from(await response.arrayBuffer());
      if (source.byteLength > MAX_INPUT_BYTES) return { status: 415 };
      const body = Buffer.from(
        await sharp(source, { limitInputPixels: MAX_INPUT_PIXELS, sequentialRead: true })
          .rotate()
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: 75 })
          .toBuffer(),
      );
      const cover = { body, sourceEtag: sourceEtag ?? "", etag: `"${(sourceEtag ?? "").replace(/^W\/|"/g, "")}-${width}"` };
      if (sourceEtag) keep(key, cover);
      return cover;
    } catch {
      return { status: 415 };
    }
  });
}

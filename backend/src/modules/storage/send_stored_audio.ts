import type { Response } from "express";
import { capRangeHeader } from "./byte_range";
import type { StorageProvider } from "./storage_provider";

/** Upper bound of one proxied read, so memory does not grow with file size. */
export const STREAM_CHUNK_BYTES = 1024 * 1024;

/** Response headers for audio that is proxied to one listener. */
export const STREAM_CACHE_CONTROL = "private, max-age=3600";

/**
 * Some hosts refuse a response that declares a length above 32 MiB, but accept
 * the same bytes sent chunked. Only an unranged request can reach this size.
 */
const MAX_DECLARED_LENGTH = 30 * 1024 * 1024;

/**
 * Sends a stored audio object, one bounded range read at a time. A request
 * without a Range header is answered 200 by streaming chunk after chunk; a
 * ranged request is answered 206 with at most one chunk.
 */
export async function sendStoredAudio(
  storage: StorageProvider,
  uri: string,
  mimeType: string,
  rangeHeader: string | undefined,
  res: Response,
): Promise<void> {
  const forwarded = capRangeHeader(rangeHeader, STREAM_CHUNK_BYTES);
  if (!forwarded) {
    res.status(416).set({ "Cache-Control": "no-store" }).end();
    return;
  }
  const first = await storage.downloadRange(uri, forwarded);
  if (!first) {
    // A Range past the end of the object, or a storage read failure.
    res.status(rangeHeader ? 416 : 502).set({ "Cache-Control": "no-store" }).end();
    return;
  }

  if (rangeHeader) {
    res.status(206).set({
      "Content-Range": `bytes ${first.start}-${first.end}/${first.total}`,
      "Accept-Ranges": "bytes",
      "Content-Length": String(first.data.length),
      "Content-Type": mimeType,
      "Cache-Control": STREAM_CACHE_CONTROL,
    });
    res.end(first.data);
    return;
  }

  res.status(200).set({
    "Accept-Ranges": "bytes",
    ...(first.total <= MAX_DECLARED_LENGTH ? { "Content-Length": String(first.total) } : {}),
    "Content-Type": mimeType,
    "Cache-Control": STREAM_CACHE_CONTROL,
  });
  await writeChunk(res, first.data);
  let next = first.end + 1;
  while (next < first.total && !res.destroyed) {
    const end = Math.min(first.total - 1, next + STREAM_CHUNK_BYTES - 1);
    const chunk = await storage.downloadRange(uri, `bytes=${next}-${end}`);
    if (!chunk || chunk.data.length === 0) {
      res.destroy(new Error("stored audio read failed mid-stream"));
      return;
    }
    await writeChunk(res, chunk.data);
    next = chunk.end + 1;
  }
  res.end();
}

/** Waits for room in the socket; a listener who left also ends the wait. */
function writeChunk(res: Response, data: Buffer): Promise<void> {
  return new Promise((resolve) => {
    if (res.write(data) || res.destroyed) {
      resolve();
      return;
    }
    const done = () => {
      res.off("drain", done);
      res.off("close", done);
      resolve();
    };
    res.on("drain", done);
    res.on("close", done);
  });
}

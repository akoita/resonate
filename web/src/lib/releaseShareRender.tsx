/** Draws a release's share image (#3033). Server only. */
import { ImageResponse } from "next/og";
import sharp from "sharp";
import type { Release } from "./api";
import { accentOf } from "./coverColours";
import { mixCurve, waveformBars, type TrackLoudness } from "./loudness";
import { serverBackendBase } from "./momentShare";
import { ReleaseImage, RELEASE_IMAGE_SIZES, type ReleaseImageFormat, type ReleaseImageModel } from "./releaseShareImage";
import { isReleaseShareable, releaseShareNames } from "./releaseShare";
import { brandFonts } from "./resonanceStoryRender";

const BRAND_ACCENT = "#C8C8C8";
const BAR_COUNT = 56;
const FETCH_TIMEOUT_MS = 6000;
const COVER_MAX_BYTES = 12 * 1024 * 1024;

function read(path: string): Promise<Response | null> {
  return fetch(`${serverBackendBase()}${path}`, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).then(
    (response) => (response.ok ? response : null),
    () => null,
  );
}

/** The cover ready to draw: any format the catalog holds, resized, with its blurred backdrop and accent. */
async function coverParts(bytes: Buffer, format: ReleaseImageFormat): Promise<Pick<ReleaseImageModel, "cover" | "backdrop" | "accent">> {
  const { width, height } = RELEASE_IMAGE_SIZES[format];
  const source = sharp(bytes, { limitInputPixels: 64_000_000 }).rotate().flatten({ background: "#0A0A0A" });
  const square = await source.resize(900, 900, { fit: "cover" }).jpeg({ quality: 88 }).toBuffer();
  const [backdrop, pixels] = await Promise.all([
    // Blurred small and enlarged: the same look for a fraction of the work.
    sharp(square)
      .resize(Math.round(width / 8), Math.round(height / 8), { fit: "cover" })
      .blur(20)
      .modulate({ saturation: 1.25 })
      .resize(width, height)
      .jpeg({ quality: 80 })
      .toBuffer(),
    sharp(square).resize(48, 48).toColourspace("srgb").removeAlpha().raw().toBuffer(),
  ]);
  const uri = (data: Buffer) => `data:image/jpeg;base64,${data.toString("base64")}`;
  return { cover: uri(square), backdrop: uri(backdrop), accent: accentOf(pixels) };
}

const CACHE_LIMIT = 60;
const cache = new Map<string, Promise<ArrayBuffer>>();

/**
 * The PNG of a release anyone may open, or null. The release is read again on
 * every call, so one that is withdrawn or restricted stops at once; only the
 * drawing is remembered.
 */
export async function renderReleaseImage(releaseId: string, format: ReleaseImageFormat): Promise<ArrayBuffer | null> {
  const path = `/catalog/releases/${encodeURIComponent(releaseId)}`;
  const release = (await (await read(path))?.json().catch(() => null)) as Release | null;
  if (!release || !isReleaseShareable(release)) return null;

  const opening = release.tracks?.[0];
  const loudness = opening
    ? ((await (await read(`/catalog/tracks/${encodeURIComponent(opening.id)}/loudness`))?.json().catch(() => null)) as TrackLoudness | null)
    : null;
  const curve = mixCurve(loudness);
  const { title, artist } = releaseShareNames(release);
  const key = JSON.stringify([release.id, format, release.artworkRevision, title, artist, opening?.id, curve?.length ?? 0]);
  const known = cache.get(key);
  if (known) return known;

  const drawing = (async () => {
    const response = release.artworkMimeType ? await read(`${path}/artwork`) : null;
    const bytes = response ? Buffer.from(await response.arrayBuffer()) : null;
    const parts =
      bytes && bytes.byteLength <= COVER_MAX_BYTES
        ? await coverParts(bytes, format).catch(() => null)
        : null;
    const model: ReleaseImageModel = {
      title,
      artist,
      ...(parts ?? { cover: null, backdrop: null, accent: BRAND_ACCENT }),
      bars: curve ? waveformBars(curve, BAR_COUNT) : [],
    };
    // A cover that didn't load this time is tried again next time.
    if (release.artworkMimeType && !parts) cache.delete(key);
    return new ImageResponse(<ReleaseImage model={model} format={format} />, {
      ...RELEASE_IMAGE_SIZES[format],
      // Only the brand face: with others loaded, scripts it lacks would come out in the serif.
      fonts: (await brandFonts()).filter((font) => font.name === "Be Vietnam Pro"),
    }).arrayBuffer();
  })();
  cache.set(key, drawing);
  drawing.catch(() => cache.delete(key));
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return drawing;
}

/** Draws a release's share image (#3033). Server only. */
import { ImageResponse } from "next/og";
import sharp from "sharp";
import type { Release } from "./api";
import { mixCurve, waveformBars, type TrackLoudness } from "./loudness";
import { serverBackendBase } from "./momentShare";
import { ReleaseImage, RELEASE_IMAGE_SIZES, type ReleaseImageFormat, type ReleaseImageModel } from "./releaseShareImage";
import { isReleaseShareable, releaseShareNames } from "./releaseShare";
import { brandFonts } from "./resonanceStoryRender";

const BRAND_ACCENT = "#B7A6FF";
const BAR_COUNT = 56;
const FETCH_TIMEOUT_MS = 6000;
const COVER_MAX_BYTES = 12 * 1024 * 1024;

function read(path: string): Promise<Response | null> {
  return fetch(`${serverBackendBase()}${path}`, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).then(
    (response) => (response.ok ? response : null),
    () => null,
  );
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const channel = (n: number) => {
    const k = (n + hue * 12) % 12;
    const value = lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The cover's most present strong colour, made light enough to read on a dark ground. */
export function accentOf(pixels: Uint8Array): string {
  const buckets = Array.from({ length: 24 }, () => ({ weight: 0, x: 0, y: 0, saturation: 0 }));
  for (let index = 0; index + 2 < pixels.length; index += 3) {
    const [r, g, b] = [pixels[index] / 255, pixels[index + 1] / 255, pixels[index + 2] / 255];
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (chroma < 0.12) continue;
    const sector = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    const angle = (sector / 6) * 2 * Math.PI;
    const bucket = buckets[Math.floor((sector / 6) * buckets.length) % buckets.length];
    bucket.weight += chroma;
    bucket.x += Math.cos(angle) * chroma;
    bucket.y += Math.sin(angle) * chroma;
    bucket.saturation += (chroma / max) * chroma;
  }
  const best = buckets.reduce((a, b) => (b.weight > a.weight ? b : a));
  // A black and white cover gets a plain light accent, not an invented colour.
  if (best.weight < pixels.length / 3 / 100) return "#DAD7E6";
  const hue = (Math.atan2(best.y, best.x) / (2 * Math.PI) + 1) % 1;
  return hslToHex(hue, Math.min(0.95, 0.45 + (best.saturation / best.weight) * 0.5), 0.76);
}

/** The cover ready to draw: any format the catalog holds, resized, with its blurred backdrop and accent. */
async function coverParts(bytes: Buffer, format: ReleaseImageFormat): Promise<Pick<ReleaseImageModel, "cover" | "backdrop" | "accent">> {
  const { width, height } = RELEASE_IMAGE_SIZES[format];
  const source = sharp(bytes, { limitInputPixels: 64_000_000 }).rotate().flatten({ background: "#08080F" });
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

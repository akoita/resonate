import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { YearRecap } from "./api";
import type { ResonanceCardKind } from "./resonance";
import { storyImageModel, type StoryImageModel } from "./resonanceStory";
import { STORY_IMAGE_SIZES, StoryImage, type StoryImageFormat } from "./resonanceStoryImage";
import { SITE_URL } from "./seo";

/** The host printed in an image's footer: the configured site, else the host that asked. */
export function imageSiteHost(requestHost?: string | null): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return new URL(SITE_URL).host;
  return requestHost || new URL(SITE_URL).host;
}

type OgFont = { name: string; data: Buffer; weight: 400 | 500 | 700 | 800; style: "normal" | "italic" };
let fonts: Promise<OgFont[]> | null = null;

/**
 * The brand face (Be Vietnam Pro, latin and latin-ext subsets), plus the
 * Resonance serif and mono, all OFL, in `public/fonts/og`.
 * `public/` ships with the standalone server, so it is read from disk; if it
 * is missing the image still renders in the default face.
 */
export function brandFonts(): Promise<OgFont[]> {
  const read = (file: string) => readFile(join(process.cwd(), "public", "fonts", "og", file));
  fonts ??= Promise.all([
    ...(["latin", "latin-ext"] as const).flatMap((subset) =>
      ([400, 700, 800] as const).map(async (weight): Promise<OgFont> => ({
        name: "Be Vietnam Pro",
        weight,
        style: "normal",
        data: await read(`be-vietnam-pro-${subset}-${weight}-normal.woff`),
      })),
    ),
    // Resonance titles and labels, as on screen (OFL, see NOTICE.md).
    read("playfair-700-italic.woff").then((data): OgFont => ({ name: "Playfair", weight: 700, style: "italic", data })),
    read("jetbrains-mono-500-normal.woff").then((data): OgFont => ({ name: "JetBrains Mono", weight: 500, style: "normal", data })),
  ]).catch(() => []);
  return fonts;
}

const COVER_MAX_BYTES = 3 * 1024 * 1024;
const COVER_TIMEOUT_MS = 4000;

/**
 * One cover as a data URI for Satori, or null. Only fetched from the API's own
 * origins (never an arbitrary host named in catalog data), PNG or JPEG only,
 * size-capped.
 */
async function coverData(url: string | null | undefined, origins: string[]): Promise<string | null> {
  if (!url) return null;
  try {
    if (!origins.includes(new URL(url).origin)) return null;
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(COVER_TIMEOUT_MS) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!res.ok || !["image/png", "image/jpeg"].includes(type)) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.byteLength > COVER_MAX_BYTES) return null;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

/** The model with its covers inlined; a cover that can't be read falls back to the drawn label. */
async function inlineCovers(model: StoryImageModel, apiBase: string): Promise<StoryImageModel> {
  const origins = [apiBase, process.env.NEXT_PUBLIC_API_URL]
    .filter((base): base is string => Boolean(base))
    .flatMap((base) => {
      try {
        return [new URL(base).origin];
      } catch {
        return [];
      }
    });
  const get = (url?: string | null) => coverData(url, origins);
  const visual = model.visual;
  const next: StoryImageModel = { ...model, cover: await get(model.cover) };
  switch (visual.kind) {
    case "planets":
      next.visual = { ...visual, artists: await Promise.all(visual.artists.map(async (a) => ({ ...a, cover: await get(a.cover) }))) };
      break;
    case "list":
      next.visual = { ...visual, items: await Promise.all(visual.items.map(async (i) => ({ ...i, cover: await get(i.cover) }))) };
      break;
    case "orbit":
      next.visual = { ...visual, picks: await Promise.all(visual.picks.map(async (p) => ({ ...p, cover: await get(p.cover) }))) };
      break;
    case "turntable":
    case "poster":
      next.visual = { ...visual, cover: await get(visual.cover) };
      break;
  }
  return next;
}

/** One story of a year as a PNG response (server only). */
export async function renderStoryImage(
  recap: YearRecap,
  kind: ResonanceCardKind,
  format: StoryImageFormat,
  seed: string,
  site: string,
  headers?: Record<string, string>,
  options: { days?: boolean; coverBase?: string } = {},
): Promise<ImageResponse> {
  const built = storyImageModel(recap, kind, options);
  const model = options.coverBase ? await inlineCovers(built, options.coverBase) : built;
  return new ImageResponse(<StoryImage model={model} seed={seed} format={format} site={site} />, {
    ...STORY_IMAGE_SIZES[format],
    fonts: await brandFonts(),
    headers,
  });
}

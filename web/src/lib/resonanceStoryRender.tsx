import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { YearRecap } from "./api";
import type { ResonanceCardKind } from "./resonance";
import { storyImageModel } from "./resonanceStory";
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
function brandFonts(): Promise<OgFont[]> {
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

/** One story of a year as a PNG response (server only). */
export async function renderStoryImage(
  recap: YearRecap,
  kind: ResonanceCardKind,
  format: StoryImageFormat,
  seed: string,
  site: string,
  headers?: Record<string, string>,
  options: { days?: boolean } = {},
): Promise<ImageResponse> {
  const model = storyImageModel(recap, kind, options);
  return new ImageResponse(<StoryImage model={model} seed={seed} format={format} site={site} />, {
    ...STORY_IMAGE_SIZES[format],
    fonts: await brandFonts(),
    headers,
  });
}

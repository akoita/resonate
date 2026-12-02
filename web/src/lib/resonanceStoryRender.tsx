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

type OgFont = { name: string; data: Buffer; weight: 400 | 700 | 800; style: "normal" };
let fonts: Promise<OgFont[]> | null = null;

/**
 * The brand face (Be Vietnam Pro, OFL, latin and latin-ext subsets in `public/fonts/og`).
 * `public/` ships with the standalone server, so it is read from disk; if it
 * is missing the image still renders in the default face.
 */
function brandFonts(): Promise<OgFont[]> {
  fonts ??= Promise.all(
    (["latin", "latin-ext"] as const).flatMap((subset) =>
      ([400, 700, 800] as const).map(async (weight) => ({
        name: "Be Vietnam Pro",
        weight,
        style: "normal" as const,
        data: await readFile(join(process.cwd(), "public", "fonts", "og", `be-vietnam-pro-${subset}-${weight}-normal.woff`)),
      })),
    ),
  ).catch(() => []);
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
): Promise<ImageResponse> {
  const model = storyImageModel(recap, kind);
  return new ImageResponse(<StoryImage model={model} seed={seed} format={format} site={site} />, {
    ...STORY_IMAGE_SIZES[format],
    fonts: await brandFonts(),
    headers,
  });
}

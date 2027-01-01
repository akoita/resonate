import { API_BASE } from "./api/core";

const COVER_PATH = /^\/catalog\/releases\/([^/?#]+)\/artwork(?:\/(v[1-9]\d{0,8}))?$/;

/** Widths a small cover can be asked for, in pixels. */
export const COVER_WIDTHS = [48, 64, 96, 128, 256, 384, 512, 640] as const;
export type CoverWidth = (typeof COVER_WIDTHS)[number];

/** In a resized cover's address, the release's cover as it is now. */
export const CURRENT_COVER = "current";

const atLeast = (pixels: number): CoverWidth => COVER_WIDTHS.find((width) => width >= pixels) ?? 640;

/**
 * Where to download a public release's cover about `size` CSS pixels wide, for
 * ordinary and for sharper screens (src/app/release/[id]/cover). Null for any
 * other picture, which has no resized copy: one kept on this device, a private
 * cover that needs sign-in, another host.
 */
export function resizedCover(url: string, size: number): { src: string; srcSet: string } | null {
  const match = url.startsWith(`${API_BASE}/`) ? COVER_PATH.exec(url.slice(API_BASE.length)) : null;
  if (!match) return null;
  const at = (pixels: number) => `/release/${match[1]}/cover/${match[2] ?? CURRENT_COVER}/${atLeast(pixels)}`;
  return { src: at(size * 2), srcSet: `${at(size)} 1x, ${at(size * 2)} 2x` };
}

/** Colours taken from a cover (#3033, #3035), light enough to read on a dark ground. */

/** For a black and white cover: a plain light accent, not an invented colour. */
const GREY_ACCENT = "#DADADA";
const HUES = 24;

interface CoverHue {
  /** How much of the cover has it. */
  weight: number;
  /** 0 to 1. */
  hue: number;
  saturation: number;
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const channel = (n: number) => {
    const k = (n + hue * 12) % 12;
    const value = lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The strong hues of an image, most present first. Empty for a grey one. `stride` is 3 for RGB, 4 for RGBA. */
function hues(pixels: ArrayLike<number>, stride: number): CoverHue[] {
  const buckets = Array.from({ length: HUES }, () => ({ weight: 0, x: 0, y: 0, saturation: 0 }));
  for (let index = 0; index + 2 < pixels.length; index += stride) {
    const [r, g, b] = [pixels[index] / 255, pixels[index + 1] / 255, pixels[index + 2] / 255];
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (chroma < 0.12) continue;
    const sector = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
    const angle = (sector / 6) * 2 * Math.PI;
    const bucket = buckets[Math.floor((sector / 6) * HUES) % HUES];
    bucket.weight += chroma;
    bucket.x += Math.cos(angle) * chroma;
    bucket.y += Math.sin(angle) * chroma;
    bucket.saturation += (chroma / max) * chroma;
  }
  return buckets
    .filter((bucket) => bucket.weight >= pixels.length / stride / 100)
    .sort((a, b) => b.weight - a.weight)
    .map((bucket) => ({
      weight: bucket.weight,
      hue: (Math.atan2(bucket.y, bucket.x) / (2 * Math.PI) + 1) % 1,
      saturation: bucket.saturation / bucket.weight,
    }));
}

/** For large flat shapes: nearer the cover's own strength, still 4.5:1 or more on black. */
const ink = ({ hue, saturation }: Pick<CoverHue, "hue" | "saturation">) => hslToHex((hue + 1) % 1, Math.min(0.85, 0.2 + saturation * 0.6), 0.68);

const light = ({ hue, saturation }: Pick<CoverHue, "hue" | "saturation">) => hslToHex((hue + 1) % 1, Math.min(0.95, 0.45 + saturation * 0.5), 0.76);

/** The cover's most present strong colour. */
export function accentOf(pixels: ArrayLike<number>, stride = 3): string {
  const [best] = hues(pixels, stride);
  return best ? light(best) : GREY_ACCENT;
}

const distance = (a: number, b: number) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

/**
 * `count` colours that can be told apart: the cover's own first, then
 * neighbours of its main colour when it has fewer.
 */
export function coverPalette(pixels: ArrayLike<number>, count: number, stride = 4): string[] {
  const found = hues(pixels, stride);
  const [best] = found;
  if (!best) return Array.from({ length: count }, () => GREY_ACCENT);
  const chosen: Pick<CoverHue, "hue" | "saturation">[] = [];
  const add = (candidate: Pick<CoverHue, "hue" | "saturation">, apart: number) => {
    if (chosen.length < count && chosen.every(({ hue }) => distance(hue, candidate.hue) >= apart)) chosen.push(candidate);
  };
  for (const candidate of found) add(candidate, 0.09);
  for (let step = 1; chosen.length < count && step <= HUES; step += 1) {
    const offset = (step % 2 ? 1 : -1) * Math.ceil(step / 2) * 0.09;
    add({ hue: (best.hue + offset + 1) % 1, saturation: best.saturation }, 0.07);
  }
  return chosen.map(ink);
}

/** The palette of the cover at `url`, or null when its pixels can't be read. */
export async function loadCoverPalette(url: string, count: number, signal: AbortSignal): Promise<string[] | null> {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob(), { resizeWidth: 40, resizeHeight: 40 });
    const canvas = document.createElement("canvas");
    canvas.width = 40;
    canvas.height = 40;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context?.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context ? coverPalette(context.getImageData(0, 0, 40, 40).data, count) : null;
  } catch {
    return null;
  }
}

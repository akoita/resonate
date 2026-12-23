/** #3032: check a release cover before it is sent, and shrink one the server would refuse. */

export const COVER_ACCEPT = "image/jpeg,image/png,image/webp";
/** The server's own limits: a cover within them is sent exactly as chosen. */
export const COVER_MAX_BYTES = 8 * 1024 * 1024;
export const COVER_MAX_PIXELS = 4096 * 4096;
/** Nothing reasonable is bigger; opening it could freeze a phone. */
export const COVER_MAX_SOURCE_BYTES = 60 * 1024 * 1024;
const RESIZED_SIDE = 3000;

export type CoverProblem = "coverTooBig" | "coverUnreadable";

export class CoverError extends Error {
  constructor(readonly problem: CoverProblem) {
    super(problem);
    this.name = "CoverError";
  }
}

export function coverFitsAsIs(type: string, bytes: number, width: number, height: number): boolean {
  return COVER_ACCEPT.split(",").includes(type) && bytes <= COVER_MAX_BYTES && width * height <= COVER_MAX_PIXELS;
}

/** The size to redraw a cover at: longest side at most 3000 pixels, never enlarged. */
export function resizedCover(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, RESIZED_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A cover the server accepts, unchanged whenever it already was. */
export async function prepareReleaseCover(source: Blob): Promise<Blob> {
  if (source.size > COVER_MAX_SOURCE_BYTES) throw new CoverError("coverTooBig");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
  } catch {
    throw new CoverError("coverUnreadable");
  }
  try {
    if (coverFitsAsIs(source.type, source.size, bitmap.width, bitmap.height)) return source;
    const { width, height } = resizedCover(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new CoverError("coverUnreadable");
    context.fillStyle = "#090909";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new CoverError("coverUnreadable");
    return blob;
  } finally {
    bitmap.close();
  }
}

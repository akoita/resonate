/** #3031: get a photo from the artist's device ready to be their profile picture. */

export const ARTIST_PICTURE_ACCEPT = "image/jpeg,image/png,image/webp";
/** Phone photos are far bigger than a profile picture needs; the browser shrinks them before the upload. */
export const ARTIST_PICTURE_MAX_SOURCE_BYTES = 40 * 1024 * 1024;
export const ARTIST_PICTURE_SIZE = 1024;

export type ArtistPictureProblem = "tooBig" | "unreadable";

export class ArtistPictureError extends Error {
  constructor(readonly problem: ArtistPictureProblem) {
    super(problem);
    this.name = "ArtistPictureError";
  }
}

/** The largest centred square of a picture, and the size to draw it at (never enlarged). */
export function centredSquare(width: number, height: number, max = ARTIST_PICTURE_SIZE) {
  const side = Math.min(width, height);
  return {
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    side,
    size: Math.min(side, max),
  };
}

/**
 * Crops the picture to a centred square and re-encodes it as a JPEG. Drawing
 * it again also drops what the camera wrote in the file, such as where the
 * photo was taken.
 */
export async function prepareArtistPicture(file: File): Promise<File> {
  if (file.size > ARTIST_PICTURE_MAX_SOURCE_BYTES) throw new ArtistPictureError("tooBig");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ArtistPictureError("unreadable");
  }
  try {
    const { x, y, side, size } = centredSquare(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context || size === 0) throw new ArtistPictureError("unreadable");
    // JPEG has no transparency: a cut-out logo sits on the app's own background, not on black.
    context.fillStyle = "#090909";
    context.fillRect(0, 0, size, size);
    context.drawImage(bitmap, x, y, side, side, 0, 0, size, size);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new ArtistPictureError("unreadable");
    return new File([blob], "artist-picture.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

/** Up to two initials for an artist without a picture. */
export function artistInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase();
}

import { isReleaseImageFormat } from "../../../../../lib/releaseShareImage";
import { renderReleaseImage } from "../../../../../lib/releaseShareRender";

export const runtime = "nodejs";

/**
 * GET /release/:id/share-image/{wide,square,story}: the designed picture of a
 * release (#3033). `wide` is its link preview. 404 for anything the public
 * can't open, so a withdrawn release loses its picture too.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; format: string }> }) {
  const { id, format } = await params;
  const image = isReleaseImageFormat(format) ? await renderReleaseImage(decodeURIComponent(id), format) : null;
  if (!image) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(image, {
    headers: {
      "Content-Type": "image/png",
      // Five minutes: short enough that a withdrawn release's picture goes away.
      "Cache-Control": "public, max-age=300",
      // For chats and posts, not for image search.
      "X-Robots-Tag": "noindex",
    },
  });
}

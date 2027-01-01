import { parseCoverRequest, resizedCoverFor } from "../../../../../../lib/resizedCover";

export const runtime = "nodejs";

/**
 * GET /release/:id/cover/{current,v3}/{48..640}: a public release's cover at
 * the width a list shows it. The browser asks again each time ("no-cache") and
 * gets a 304 when it already has it, so a withdrawn cover is never shown from
 * an old copy. The image optimizer can't promise that: it answers from its own
 * copy first.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; version: string; width: string }> }) {
  const { id, version, width } = await params;
  const wanted = parseCoverRequest(id, version, width);
  const cover = wanted ? await resizedCoverFor(wanted) : { status: 404 };
  if ("status" in cover) return new Response(null, { status: cover.status, headers: { "Cache-Control": "no-store" } });
  const headers: Record<string, string> = { "Cache-Control": "no-cache" };
  if (cover.sourceEtag) headers.ETag = cover.etag;
  if (cover.sourceEtag && request.headers.get("if-none-match")?.replace(/^W\//, "") === cover.etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(cover.body, {
    headers: { ...headers, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" },
  });
}

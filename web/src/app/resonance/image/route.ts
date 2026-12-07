import type { NextRequest } from "next/server";
import type { YearRecap } from "../../../lib/api";
import { serverBackendBase } from "../../../lib/momentShare";
import { fetchSharedResonance, isShareToken, sharedSeed } from "../../../lib/resonancePublic";
import { isStoryKind } from "../../../lib/resonanceStory";
import { isStoryImageFormat } from "../../../lib/resonanceStoryImage";
import { imageSiteHost, renderStoryImage } from "../../../lib/resonanceStoryRender";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEED_PATTERN = /^[A-Za-z0-9:_-]{1,120}$/;

/**
 * One Resonance story as a PNG to download, in the shape asked for.
 *
 * - `?token=<share token>`: from a public link, no sign-in.
 * - `?year=<year>` with the listener's own `Authorization` header: their own
 *   year, before or without making a public link. The header is passed
 *   through to the backend and never stored.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const story = params.get("story") ?? "outro";
  const format = params.get("format") ?? "story";
  if (!isStoryKind(story) || !isStoryImageFormat(format)) {
    return new Response("Unknown story or format", { status: 400 });
  }

  let recap: YearRecap | null = null;
  let seed = "";
  const token = params.get("token");
  if (token) {
    if (!isShareToken(token)) return new Response("Not found", { status: 404 });
    recap = await fetchSharedResonance(token);
    if (recap) seed = sharedSeed(token, recap.year);
  } else {
    const auth = request.headers.get("authorization");
    const year = params.get("year");
    if (!auth || !year || !/^\d{4}$/.test(year)) return new Response("Sign in to download your year", { status: 401 });
    const res = await fetch(`${serverBackendBase()}/listening/recap?year=${year}`, {
      headers: { authorization: auth },
      cache: "no-store",
    });
    if (res.status === 401) return new Response("Sign in to download your year", { status: 401 });
    if (res.ok) recap = (await res.json()) as YearRecap;
    const asked = params.get("seed") ?? "";
    seed = SEED_PATTERN.test(asked) ? asked : `listener:${year}`;
  }
  if (!recap) return new Response("Not found", { status: 404 });

  return renderStoryImage(recap, story, format, seed, imageSiteHost(request.headers.get("host")), {
    "Content-Disposition": `attachment; filename="resonance-${recap.year}-${story}-${format}.png"`,
    "Cache-Control": "private, no-store",
  }, token ? {} : { days: true, coverBase: serverBackendBase() });
}

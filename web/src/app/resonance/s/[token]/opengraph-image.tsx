import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { fetchSharedResonance, sharedSeed } from "../../../../lib/resonancePublic";
import { imageSiteHost, renderStoryImage } from "../../../../lib/resonanceStoryRender";

export const runtime = "nodejs";
export const alt = "A year in music on Resonate";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The link preview of a shared year: its closing card, wide. */
export default async function OpengraphImage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const recap = await fetchSharedResonance(token);
  if (!recap) notFound();
  return renderStoryImage(recap, "outro", "wide", sharedSeed(token, recap.year), imageSiteHost((await headers()).get("host")));
}

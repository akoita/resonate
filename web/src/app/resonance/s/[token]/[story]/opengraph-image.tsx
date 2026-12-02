import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { fetchSharedResonance, sharedSeed } from "../../../../../lib/resonancePublic";
import { isStoryKind } from "../../../../../lib/resonanceStory";
import { imageSiteHost, renderStoryImage } from "../../../../../lib/resonanceStoryRender";

export const runtime = "nodejs";
export const alt = "One story from a year in music on Resonate";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The link preview of one shared story, wide. */
export default async function OpengraphImage({ params }: { params: Promise<{ token: string; story: string }> }) {
  const { token, story } = await params;
  const recap = await fetchSharedResonance(token);
  if (!recap || !isStoryKind(story)) notFound();
  return renderStoryImage(recap, story, "wide", sharedSeed(token, recap.year), imageSiteHost((await headers()).get("host")));
}

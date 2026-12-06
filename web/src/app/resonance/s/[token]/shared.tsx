import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SharedResonance } from "../../../../components/resonance/SharedResonance";
import { resonanceArchetype, type ResonanceCardKind } from "../../../../lib/resonance";
import { fetchSharedResonance, resonanceSharePath, sharedSeed } from "../../../../lib/resonancePublic";
import { availableStoryKinds, isStoryKind, storyImageModel } from "../../../../lib/resonanceStory";
import { publicMetadata } from "../../../../lib/seo";
import { resonanceSerif } from "../../../../lib/resonanceFont";
import "../../../../styles/resonance.css";

const FALLBACK = {
  title: "Resonance",
  description: "A year in music on Resonate, the music app where every play counts for the artist you hear.",
};

/** Metadata for a public Resonance link: the year (or one story) as the preview. Never indexed. */
export async function sharedMetadata(token: string, story?: string): Promise<Metadata> {
  const recap = await fetchSharedResonance(token);
  const kind = story && isStoryKind(story) ? story : null;
  const path = resonanceSharePath(token, kind);
  if (!recap) return { ...publicMetadata({ ...FALLBACK, path }), robots: { index: false, follow: false } };
  const archetype = resonanceArchetype(recap);
  const model = kind ? storyImageModel(recap, kind) : null;
  const headline = model ? (model.big ? `${model.eyebrow}: ${model.big}` : model.title) : archetype.name;
  const title = `${headline} · Resonance ${recap.year}`;
  return {
    ...publicMetadata({
      title,
      description: `${archetype.line} ${FALLBACK.description}`,
      path,
      image: `${path}/opengraph-image`,
      imageAlt: model?.alt ?? `${archetype.name}: a year in music on Resonate`,
      openGraphType: "article",
    }),
    // A listener's year is shared by link, not published for search.
    robots: { index: false, follow: false },
  };
}

export async function SharedResonancePage({ token, story }: { token: string; story?: string }) {
  const recap = await fetchSharedResonance(token);
  if (!recap) notFound();
  let start: ResonanceCardKind | null = null;
  if (story !== undefined) {
    if (!isStoryKind(story) || !availableStoryKinds(recap).includes(story)) notFound();
    start = story;
  }
  return (
    <main className={`rz-page ${resonanceSerif.variable}`}>
      <h1 className="visually-hidden">A {recap.year} in Resonance, shared by a Resonate listener</h1>
      <SharedResonance recap={recap} token={token} seed={sharedSeed(token, recap.year)} start={start} />
    </main>
  );
}

import type { Metadata } from "next";
import { getRelease } from "../../../lib/api";
import { isReleaseShareable, releaseImagePath } from "../../../lib/releaseShare";
import { hasMixerStems, releaseShareDescription } from "../../../lib/listeningShare";
import {
  canonicalPath,
  decodePathSegment,
  publicMetadata,
  safeText,
} from "../../../lib/seo";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const releaseId = decodePathSegment(id);

  try {
    const release = await getRelease(releaseId);
    // A withdrawn or held release has no preview: not its name, not its cover.
    if (!release || !isReleaseShareable(release)) throw new Error("not shareable");
    const title = safeText(release.title, "Release", 70);
    const artist = safeText(
      release.primaryArtist || release.artist?.displayName,
      "Resonate artist",
      80,
    );
    const type = safeText(release.type, "Release", 40).toLowerCase();
    const genre = safeText(release.genre, "", 40);
    const details = [type, genre].filter(Boolean).join(" · ");
    const description = releaseShareDescription({
      title,
      artist,
      details,
      hasStems: (release.tracks ?? []).some((track) => hasMixerStems(track.stems)),
    });

    return publicMetadata({
      title,
      description,
      image: releaseImagePath(release, "wide"),
      imageAlt: `${title}, ${artist}`,
      path: canonicalPath("release", releaseId),
    });
  } catch {
    return publicMetadata({
      title: "Release",
      description: "Discover releases and remixable music on Resonate.",
      path: canonicalPath("release", releaseId),
    });
  }
}

export default function RouteLayout({ children }: { children: React.ReactNode }) {
  return children;
}

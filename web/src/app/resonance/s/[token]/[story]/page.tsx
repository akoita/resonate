import type { Metadata } from "next";
import { SharedResonancePage, sharedMetadata } from "../shared";

interface Props {
  params: Promise<{ token: string; story: string }>;
}

/** One story of a shared year, opened on that story, with its own preview image. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token, story } = await params;
  return sharedMetadata(token, story);
}

export default async function SharedResonanceStoryRoute({ params }: Props) {
  const { token, story } = await params;
  return <SharedResonancePage token={token} story={story} />;
}

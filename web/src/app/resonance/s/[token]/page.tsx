import type { Metadata } from "next";
import { SharedResonancePage, sharedMetadata } from "./shared";

interface Props {
  params: Promise<{ token: string }>;
}

/** A listener's public Resonance link: their year as a story anyone can watch. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  return sharedMetadata(token);
}

export default async function SharedResonanceRoute({ params }: Props) {
  const { token } = await params;
  return <SharedResonancePage token={token} />;
}

"use client";

import type { YearRecap } from "../../lib/api";
import { type ResonanceCardKind, resonateShowcaseUrl } from "../../lib/resonance";
import { ResonanceStory } from "./ResonanceStory";

/** A year someone shared by link, with a quiet line about what Resonate is. */
export function SharedResonance({
  recap,
  token,
  seed,
  start,
}: {
  recap: YearRecap;
  token: string;
  seed: string;
  start: ResonanceCardKind | null;
}) {
  const showcase = resonateShowcaseUrl();
  return (
    <>
      <ResonanceStory
        key={token}
        recap={recap}
        seed={seed}
        artistRecapAvailable={false}
        onYear={() => undefined}
        shared={{ start }}
      />
      <p className="rz-made-on">
        A year in music, shared from{" "}
        <a href={showcase} {...(showcase.startsWith("http") ? { target: "_blank", rel: "noopener" } : {})}>
          Resonate
        </a>
        , the music app where every play counts for the artist you hear.
      </p>
    </>
  );
}

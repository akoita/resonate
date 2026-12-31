"use client";

import { useTranslations } from "next-intl";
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
  const t = useTranslations("Resonance");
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
        {t.rich("shared.footer", { link: (chunks) => <a href={showcase} {...(showcase.startsWith("http") ? { target: "_blank", rel: "noopener" } : {})}>{chunks}</a> })}
      </p>
    </>
  );
}

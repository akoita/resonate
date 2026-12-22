import { useTranslations } from "next-intl";
import type { Release } from "../../lib/api";
import { releaseImagePath } from "../../lib/releaseShare";
import styles from "./release.module.css";

/** Pictures of the release to save and post (#3033). */
export function ReleaseImageLinks({ release }: { release: Release }) {
  const t = useTranslations("ReleaseLive");
  return (
    <p className={styles.imageLinks}>
      <span>{t("saveImage")}</span>
      {(["square", "story"] as const).map((format) => (
        <a key={format} href={releaseImagePath(release, format)} download={`resonate-${format}.png`}>
          {t(`formats.${format}`)}
        </a>
      ))}
    </p>
  );
}

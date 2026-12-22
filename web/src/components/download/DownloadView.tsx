"use client";

import { useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  DESKTOP_DOWNLOADS,
  DESKTOP_SYSTEMS,
  DESKTOP_VERSION,
  detectDesktopSystem,
  LINUX_DEB_DOWNLOAD,
  type DesktopSystem,
} from "../../lib/desktopDownloads";
import { SurfaceGate } from "../system/SurfaceGate";
import "../../styles/download.css";

const never = () => () => {};
const visitorSystem = () => detectDesktopSystem(navigator.userAgent, navigator.maxTouchPoints);

/** One button for the visitor's computer, and how to open the file. */
function Downloads() {
  const t = useTranslations("Download");
  const detected = useSyncExternalStore(never, visitorSystem, () => null);
  const [chosen, setChosen] = useState<DesktopSystem | null>(null);
  const system = chosen ?? detected;
  const others = DESKTOP_SYSTEMS.filter((other) => other !== system);

  return (
    <>
      {system ? (
        <div className="download-main">
          <a className="ui-btn ui-btn-primary download-main__button" href={DESKTOP_DOWNLOADS[system]}>
            {t(`button.${system}`)}
          </a>
          <p className="download-main__note">{t(`needs.${system}`, { version: DESKTOP_VERSION })}</p>
          {system === "linux" && <a className="download-link" href={LINUX_DEB_DOWNLOAD}>{t("deb")}</a>}
        </div>
      ) : (
        <p className="download-main__note">{t("onComputer")}</p>
      )}

      <div className="download-others" role="group" aria-label={t("others")}>
        <span>{system ? t("others") : t("choose")}</span>
        {others.map((other) => (
          <button key={other} type="button" className="download-link" onClick={() => setChosen(other)}>
            {t(`systems.${other}`)}
          </button>
        ))}
      </div>

      {system && (
        <section className="download-steps" aria-labelledby="download-steps-title">
          <h2 id="download-steps-title">{t("stepsTitle")}</h2>
          <ol>
            <li>{t(`steps.${system}.open`)}</li>
            <li>{t(`steps.${system}.allow`)}</li>
            <li>{t("steps.start")}</li>
          </ol>
          <p className="download-main__note">{t("whyWarning")}</p>
        </section>
      )}
    </>
  );
}

export function DownloadView() {
  const t = useTranslations("Download");
  return (
    <main className="download-page">
      <header>
        <h1>{t("title")}</h1>
        <p className="download-page__lead">{t("lead")}</p>
      </header>
      <SurfaceGate surface="desktopApp" fallback={<p className="download-main__note">{t("unavailable")}</p>}>
        <Downloads />
      </SurfaceGate>
      <Image
        className="download-page__picture"
        src="/help/screenshots/desktop-app.png"
        alt={t("pictureAlt")}
        width={1440}
        height={900}
        sizes="(max-width: 960px) 100vw, 920px"
        priority
      />
      <p className="download-main__note">
        <Link className="download-link" href="/help/desktop-app">{t("guide")}</Link>
      </p>
    </main>
  );
}

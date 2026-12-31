"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useKnownText } from "../../i18n/CatalogProvider";
import { useLabels } from "../../i18n/useLabels";
import type { TrackPartsOutcome } from "../../lib/officialStems";
import { Button } from "../ui/Button";
import { formatFileSize } from "../../lib/releaseUpload";
import styles from "./upload.module.css";

export type UploadStage =
  | { step: "confirm"; gettingFeeMoney?: boolean }
  | { step: "send"; sent: number }
  | { step: "receive" }
  /** The artist's own parts, one track after the other, once the songs are in. */
  | { step: "parts"; track: number; total: number; title: string };
const ORDER = ["confirm", "send", "receive"] as const;
/** With no deposit nothing comes before the files: the record is written while they are sent. */
const ORDER_AT_ONCE = ["send", "receive"] as const;
const STEP_TITLES = { send: "stepSend", receive: "stepReceive", parts: "stepParts" } as const;

/** The title of a step that replaced the form: focused, so everyone notices the change. */
function StepTitle({ children }: { children: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.closest("section")?.scrollIntoView({ block: "start", behavior: "instant" });
    ref.current?.focus({ preventScroll: true });
  }, []);
  return <h1 ref={ref} tabIndex={-1} className={styles.title}>{children}</h1>;
}

/** What is happening while a release is published: real steps, and the real share sent (#3032). */
export function UploadProgress({ title, stage, totalBytes, deposit, parts = false, byEmail = false }: {
  title: string;
  stage: UploadStage;
  totalBytes: number;
  deposit: boolean;
  /** The artist added parts of their own: they are sent and checked after the songs. */
  parts?: boolean;
  /** Signed in with email or Google: there is no passkey to ask for. */
  byEmail?: boolean;
}) {
  const t = useTranslations("Upload");
  const order: readonly UploadStage["step"][] = [...(deposit ? ORDER : ORDER_AT_ONCE), ...(parts ? ["parts" as const] : [])];
  const current = order.indexOf(stage.step);
  const sent = stage.step === "send" ? stage.sent : 0;
  return (
    <section className={styles.panel}>
      <StepTitle>{t("progressTitle", { title })}</StepTitle>
      <ol className={styles.steps}>
        {order.map((step, index) => {
          const state = index < current ? "done" : index === current ? "current" : "next";
          return (
            <li key={step} data-state={state} aria-current={state === "current" ? "step" : undefined}>
              <strong>{t(step === "confirm" ? (byEmail ? "stepRecord" : "stepConfirm") : STEP_TITLES[step])}</strong>
              {step === "confirm" && state === "current" ? <small role="status">{t(stage.step === "confirm" && stage.gettingFeeMoney ? "stepFeeMoney" : deposit ? "stepDeposit" : "stepConfirmHelp")}</small> : null}
              {step === "send" && state === "current" ? (
                <>
                  <progress className={styles.bar} max={1} value={sent} aria-label={t("stepSend")} />
                  <small>{t("stepSent", { sent: formatFileSize(Math.round(sent * totalBytes), t("byte")), total: formatFileSize(totalBytes, t("byte")) })}</small>
                </>
              ) : null}
              {step === "parts" && stage.step === "parts" ? (
                <small role="status">{t("stepPartsTrack", { position: stage.track + 1, total: stage.total, title: stage.title })}</small>
              ) : null}
            </li>
          );
        })}
      </ol>
      <p className={styles.hint}>{t(stage.step === "parts" ? "keepOpenParts" : "keepOpen")}</p>
      {deposit || byEmail ? null : <p className={styles.hint}>{t("recordNote")}</p>}
    </section>
  );
}

/** The files are in: what happens now, and where to go (#3032). */
export function UploadDone({ title, releaseId, cover, parts = [], onAnother }: {
  title: string;
  releaseId: string;
  cover: string | null;
  /** What became of the artist's own parts, by track. Empty when none were added. */
  parts?: TrackPartsOutcome[];
  onAnother: () => void;
}) {
  const t = useTranslations("Upload");
  const format = useFormatter();
  const say = useKnownText();
  const { stemType } = useLabels();
  const added = parts.filter((track) => track.added.length > 0);
  const refused = parts.filter((track) => track.issues.length > 0);
  const unsent = parts.filter((track) => track.failed);
  return (
    <section className={styles.panel} data-testid="upload-done">
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local preview of the artist's own file
        <img className={styles.doneCover} src={cover} alt="" />
      ) : null}
      <header className={styles.header}>
        <StepTitle>{t("doneTitle", { title })}</StepTitle>
        <p className={styles.lede}>{t("doneLede")}</p>
      </header>
      <ul className={styles.next}>
        <li>{t("nextSeparate")}</li>
        <li>{t("nextNotice")}</li>
        <li>{t("nextEdit")}</li>
      </ul>
      {added.length > 0 ? (
        <div className={styles.partsDone} data-testid="upload-parts-added">
          <strong>{t("parts.addedTitle")}</strong>
          <ul>
            {added.map((track) => (
              <li key={track.trackTitle}>
                {t("parts.addedTrack", { title: track.trackTitle, list: format.list(track.added.map((type) => stemType(type))) })}
              </li>
            ))}
          </ul>
          <p className={styles.hint}>{t(added.some((track) => track.waiting) ? "parts.addedWaiting" : "parts.addedHelp")}</p>
        </div>
      ) : null}
      {refused.length > 0 || unsent.length > 0 ? (
        <div className={styles.partsRefused} role="alert" data-testid="upload-parts-refused">
          <strong>{t("parts.refusedTitle")}</strong>
          {refused.map((track) => (
            <div key={track.trackTitle}>
              <p>{track.trackTitle}</p>
              <ul>
                {track.issues.map((issue) => <li key={issue.message}>{say(issue.message)}</li>)}
              </ul>
            </div>
          ))}
          {unsent.length > 0 ? (
            <p>{t("parts.unsent", { count: unsent.length, titles: format.list(unsent.map((track) => track.trackTitle)) })}</p>
          ) : null}
          <p className={styles.hint}>{t("parts.refusedHelp")}</p>
        </div>
      ) : null}
      <div className={styles.actions}>
        <Link className="ui-btn ui-btn-primary" href={`/release/${encodeURIComponent(releaseId)}?pending=1`}>
          {t("openRelease")}
        </Link>
        <Button variant="ghost" onClick={onAnother}>{t("another")}</Button>
      </div>
    </section>
  );
}

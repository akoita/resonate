"use client";

import Link from "next/link";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ApiRequestError,
  acceptParticipationAgreement,
  getArtistParticipation,
  getParticipationAgreement,
  updateParticipationChoices,
  type ArtistParticipationStatus,
  type ParticipationAgreementText,
  type ParticipationConsentChoices,
} from "../../lib/api";
import {
  CHOICE_GROUP_LEGENDS,
  PARTICIPATION_CHOICES,
  type ChoiceGroup,
  changedChoices,
  choiceIsOn,
  describeChange,
  groupStateLine,
  withChoice,
} from "../../lib/participationChoices";
import { AgreementText } from "../legal/AgreementText";
import { Button } from "../ui/Button";
import styles from "./ArtistParticipationPanel.module.css";
import { useKnownText } from "../../i18n/CatalogProvider";
import { formatDate } from "../../i18n/format";

type Props = {
  token: string;
  artistId: string;
  /** Onboarding shows the agreement open and a single Accept button. */
  mode: "onboarding" | "settings";
  onAccepted?: (status: ArtistParticipationStatus) => void;
};

/**
 * The artist participation agreement and the artist's consent choices
 * (#2666): read and accept the current version, change the choices later,
 * and see every change with its date.
 */
export function ArtistParticipationPanel({ token, artistId, mode, onAccepted }: Props) {
  const say = useKnownText();
  const locale = useLocale();
  const day = (iso: string) => formatDate(iso, { year: "numeric", month: "long", day: "numeric" }, locale);
  const t = useTranslations("Participation");
  const [agreement, setAgreement] = useState<ParticipationAgreementText | null>(null);
  const [status, setStatus] = useState<ArtistParticipationStatus | null>(null);
  const [draft, setDraft] = useState<ParticipationConsentChoices | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getParticipationAgreement(), getArtistParticipation(token, artistId)])
      .then(([text, current]) => {
        if (cancelled) return;
        setAgreement(text);
        setStatus(current);
        setDraft(current.needsAcceptance ? current.defaultChoices : current.choices);
        setMessage(null);
      })
      .catch(() => {
        if (!cancelled) setMessage(t("loadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [token, artistId, reload, t]);

  if (!status || !draft || !agreement) {
    return (
      <div className={styles.panel}>
        <p className={styles.muted} role="status">{message ?? t("loading")}</p>
      </div>
    );
  }

  const needsAcceptance = status.needsAcceptance;
  const unavailable = !status.agreement.available;
  const pending = changedChoices(status.choices, draft);
  const hasChanges = Object.keys(pending).length > 0;

  const accept = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const next = await acceptParticipationAgreement(token, artistId, {
        version: agreement.version,
        textHash: agreement.textHash,
        choices: draft,
      });
      setStatus(next);
      setDraft(next.choices);
      setAgreed(false);
      onAccepted?.(next);
    } catch (err) {
      const code = err instanceof ApiRequestError ? (err.details as { code?: unknown } | null)?.code : null;
      if (code === "participation_agreement_changed") {
        setMessage(t("updated"));
        setReload((n) => n + 1);
      } else if (code === "participation_agreement_unavailable") {
        setMessage(t("notOpen"));
      } else {
        setMessage(t("acceptFailed"));
      }
    } finally {
      setBusy(false);
    }
  };

  const saveChoices = async () => {
    if (!hasChanges) return;
    setBusy(true);
    setMessage(null);
    try {
      const next = await updateParticipationChoices(token, artistId, pending);
      setStatus(next);
      setDraft(next.choices);
      setMessage(t("saved"));
    } catch {
      setMessage(t("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const choiceGroup = (group: ChoiceGroup, folded = false) => (
    <fieldset key={group} className={styles.choices} disabled={busy || (needsAcceptance && unavailable)}>
      <legend className={folded ? styles.hiddenLegend : styles.legend}>{say(CHOICE_GROUP_LEGENDS[group])}</legend>
      {PARTICIPATION_CHOICES.filter((choice) => choice.group === group).map((choice) => (
        <label key={choice.setting} className={styles.choice}>
          <input
            type="checkbox"
            checked={choiceIsOn(draft, choice.setting)}
            onChange={(event) => setDraft(withChoice(draft, choice.setting, event.target.checked))}
          />
          <span>
            <strong>{say(choice.label)}</strong>
            <small>{say(choice.help)}</small>
          </span>
        </label>
      ))}
      {mode === "settings" && group === "music" && choiceIsOn(draft, "aiRemixApproval") ? (
        <p className={styles.notice}>
          <Link href="/artist/remix-approvals">{t("remixes")}</Link>
        </p>
      ) : null}
      {group === "agents" ? (
        <p className={styles.notice}>
          <Link href="/agent-rules">{t("rules")}</Link>
        </p>
      ) : null}
    </fieldset>
  );

  const choiceList = (
    <>
      {choiceGroup("music")}
      {mode === "onboarding" ? (
        // #3031: folded during setup. The summary keeps each default in sight.
        <details className={styles.fold}>
          <summary>
            <strong>{say(CHOICE_GROUP_LEGENDS.agents)}</strong>
            <small>{groupStateLine(draft, "agents", say)}</small>
          </summary>
          {choiceGroup("agents", true)}
        </details>
      ) : (
        choiceGroup("agents")
      )}
    </>
  );

  return (
    <div className={styles.panel}>
      {agreement.placeholder ? (
        <p className={styles.notice}>
          {t("draft")}
        </p>
      ) : null}

      {needsAcceptance ? (
        <>
          <p className={styles.lead}>
            {status.acceptances.length > 0
              ? t("changed")
              : t("before")}
          </p>
          <div className={styles.agreement} tabIndex={0} aria-label={t("agreement")}>
            <AgreementText markdown={agreement.text} />
          </div>
          {choiceList}
          {unavailable ? (
            <p className={styles.notice}>{t("notOpen")}</p>
          ) : (
            <>
              <label className={styles.agree}>
                <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} disabled={busy} />
                <span>{t("haveRead", { version: agreement.version })}</span>
              </label>
              <Button variant="primary" onClick={accept} disabled={!agreed || busy}>
                {busy ? t("saving") : mode === "onboarding" ? t("acceptContinue") : t("accept")}
              </Button>
            </>
          )}
        </>
      ) : (
        <>
          <p className={styles.lead}>
            {t("accepted", { version: status.accepted?.version ?? "", date: status.accepted ? day(status.accepted.acceptedAt) : "" })}
          </p>
          <details className={styles.read}>
            <summary>{t("readAccepted")}</summary>
            <div className={styles.agreement} tabIndex={0} aria-label={t("agreement")}>
              <AgreementText markdown={agreement.text} />
            </div>
          </details>
          {choiceList}
          <div className={styles.actions}>
            <Button variant="primary" onClick={saveChoices} disabled={!hasChanges || busy}>
              {busy ? t("saving") : t("save")}
            </Button>
            {hasChanges ? (
              <Button variant="ghost" onClick={() => setDraft(status.choices)} disabled={busy}>
                {t("undo")}
              </Button>
            ) : null}
          </div>
          <p className={styles.muted}>
            {t("applies")}
          </p>
          {status.history.length > 0 ? (
            <details className={styles.read}>
              <summary>{t("history")}</summary>
              <ul className={styles.history}>
                {status.history.map((change) => (
                  <li key={`${change.setting}-${change.changedAt}`}>
                    <time dateTime={change.changedAt}>{day(change.changedAt)}</time>
                    <span>{describeChange(change, say)}</span>
                    <small>{change.source === "onboarding" ? "at sign-up" : t("inSettings")}</small>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}

      {message ? <p className={styles.message} role="status">{message}</p> : null}
    </div>
  );
}

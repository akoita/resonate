"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import AuthGate from "../auth/AuthGate";
import { useAuth } from "../auth/AuthProvider";
import { confirmAdult, getAdultConfirmation } from "../../lib/api";
import styles from "./AdultConfirmation.module.css";

type Answer = "checking" | "needed" | "confirmed" | "unavailable";

/**
 * Asks once, before the first AI generation, that the person is 18 or older
 * (#3000). The server keeps the answer on the account and refuses to generate
 * without it; this only decides what to show.
 */
export function AdultConfirmation({ title, children }: { title: string; children: ReactNode }) {
  return (
    <AuthGate title={title}>
      <Confirmation>{children}</Confirmation>
    </AuthGate>
  );
}

function Confirmation({ children }: { children: ReactNode }) {
  const t = useTranslations("AdultConfirmation");
  const { token } = useAuth();
  const [answer, setAnswer] = useState<Answer>("checking");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getAdultConfirmation(token)
      .then(({ confirmedAt }) => { if (!cancelled) setAnswer(confirmedAt ? "confirmed" : "needed"); })
      // A renewed session must not close the page on someone who already answered.
      .catch(() => { if (!cancelled) setAnswer((now) => (now === "confirmed" ? now : "unavailable")); });
    return () => { cancelled = true; };
  }, [token, attempt]);

  const submit = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const { confirmedAt } = await confirmAdult(token);
      if (!confirmedAt) throw new Error("The confirmation was not saved");
      setAnswer("confirmed");
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [token, saving]);

  if (answer === "confirmed") return <>{children}</>;

  if (answer === "checking") {
    return <p className={styles.checking} role="status">{t("checking")}</p>;
  }

  if (answer === "unavailable") {
    return (
      <section className={styles.card}>
        <p role="alert">{t("unavailable")}</p>
        <button
          type="button"
          className={styles.button}
          onClick={() => { setAnswer("checking"); setAttempt((n) => n + 1); }}
        >
          {t("retry")}
        </button>
      </section>
    );
  }

  return (
    <form className={styles.card} onSubmit={submit} aria-labelledby="adult-confirmation-title">
      <h1 id="adult-confirmation-title" className={styles.title}>{t("title")}</h1>
      <p>{t("lede")}</p>
      <p>{t("why")}</p>
      <label className={styles.choice}>
        <input type="checkbox" name="adult" required />
        <span>{t("choice")}</span>
      </label>
      {failed ? <p role="alert" className={styles.error}>{t("failed")}</p> : null}
      <button type="submit" className={styles.button} disabled={saving}>
        {saving ? t("saving") : t("continue")}
      </button>
      <p className={styles.note}>{t("note")}</p>
    </form>
  );
}

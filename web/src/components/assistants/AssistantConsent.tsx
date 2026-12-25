"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import AuthGate from "../auth/AuthGate";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../ui/Button";
import {
  answerAssistantSignInRequest,
  answerAssistantSignInRequestWithClaude,
  getAssistantSignInRequest,
  getAssistantSignInRequestWithClaude,
  type AssistantSignInRequest,
  type AssistantSignInRequestWithClaude,
} from "../../lib/api";
import { claudeErrorMessage, claudeNotice, safeResumeUrl } from "./assistantConsent";
import styles from "./AssistantConsent.module.css";

type State =
  | { kind: "loading" }
  | { kind: "ready"; request: AssistantSignInRequest }
  | { kind: "sending"; request: AssistantSignInRequest; answer: "allow" | "cancel" }
  | { kind: "error"; message: string };

type ClaudeState =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "ready"; request: AssistantSignInRequestWithClaude }
  | { kind: "failed" };

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * The consent screen of assistant sign-in (#2807, ADR-TE-9). An outside
 * assistant asked to act for this listener: say which one, list what it may do
 * in plain words, and let the listener allow or cancel. Nothing here can buy,
 * pay or move money; the scopes do not exist.
 *
 * After "Continue with Claude" (#3004) the page carries a one-time `claude`
 * ticket. A person whose Claude account is already linked answers without a
 * Resonate session; anyone else signs in (or signs up) first, and Allow links
 * their Claude account.
 */
export default function AssistantConsent() {
  const t = useTranslations("AssistantConsent");
  const params = useSearchParams();
  const uid = params.get("uid") ?? "";
  const ticket = params.get("claude") ?? "";
  const claudeError = params.get("claude_error");
  const { token, sessionChecked } = useAuth();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [claude, setClaude] = useState<ClaudeState>(ticket ? { kind: "loading" } : { kind: "none" });

  useEffect(() => {
    if (!ticket || !uid) return;
    let cancelled = false;
    getAssistantSignInRequestWithClaude(uid, ticket)
      .then((request) => {
        if (cancelled) return;
        setClaude({ kind: "ready", request });
        if (request.claude.match === "linked") setState({ kind: "ready", request });
      })
      .catch(() => {
        if (!cancelled) setClaude({ kind: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [ticket, uid]);

  const linked = claude.kind === "ready" && claude.request.claude.match === "linked";
  const waitingForClaude = claude.kind === "loading";

  useEffect(() => {
    if (!token || !uid || linked || waitingForClaude) return;
    let cancelled = false;
    getAssistantSignInRequest(token, uid)
      .then((request) => {
        if (!cancelled) setState({ kind: "ready", request });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({ kind: "error", message: errorText(error, t("error.load")) });
      });
    return () => {
      cancelled = true;
    };
  }, [token, uid, linked, waitingForClaude, t]);

  const answer = async (choice: "allow" | "cancel") => {
    if (state.kind !== "ready") return;
    if (!linked && !token) return;
    setState({ kind: "sending", request: state.request, answer: choice });
    try {
      const { redirectTo } = linked
        ? await answerAssistantSignInRequestWithClaude(uid, ticket, choice)
        : await answerAssistantSignInRequest(token!, uid, choice, claude.kind === "ready" ? ticket : null);
      const next = safeResumeUrl(redirectTo);
      if (!next) throw new Error(t("error.finish"));
      window.location.assign(next);
    } catch (error) {
      setState({ kind: "error", message: errorText(error, t("error.generic")) });
    }
  };

  if (!uid) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <h1 className={styles.title}>{t("none.title")}</h1>
          <p className={styles.copy}>{t("none.body")}</p>
        </section>
      </main>
    );
  }

  const notice =
    claude.kind === "ready"
      ? claudeNotice(claude.request.claude)
      : claude.kind === "failed"
        ? claudeErrorMessage("failed")
        : claudeErrorMessage(claudeError);

  const card = (
    <section className={styles.card} aria-busy={state.kind === "loading" || state.kind === "sending"}>
      {state.kind === "loading" ? (
        <p className={styles.copy}>
          {!linked && !sessionChecked ? t("checkingSession") : t("loadingRequest")}
        </p>
      ) : null}

      {state.kind === "error" ? (
        <>
          <h1 className={styles.title}>{t("couldNot")}</h1>
          <p className={styles.copy} role="alert">{state.message}</p>
        </>
      ) : null}

      {state.kind === "ready" || state.kind === "sending" ? (
        <>
          <span className={styles.kicker}>{t("title")}</span>
          <h1 className={styles.title}>
            {t("allowBefore")}{" "}<span className={styles.client}>{state.request.client.name}</span>{" "}{t("allowAfter")}
          </h1>
          {linked && claude.kind === "ready" ? (
            <p className={styles.copy}>
              {t("claude")}{claude.request.claude.email ? <>{" "}{t.rich("asEmail", { email: claude.request.claude.email, strong: (chunks) => <strong>{chunks}</strong> })}</> : null}.
            </p>
          ) : null}
          <p className={styles.copy}>
            {state.request.client.redirectHost ? (
              <>
                {t.rich("returnTo", { redirectHost: state.request.client.redirectHost, strong: (chunks) => <strong>{chunks}</strong> })}{" "}
              </>
            ) : null}
            {t("notReviewed")}
          </p>

          <h2 className={styles.subtitle}>{t("able")}</h2>
          <ul className={styles.scopes}>
            {state.request.scopes.map((scope) => (
              <li key={scope.scope} className={styles.scope}>
                <strong>{scope.label}</strong>
                <span>{scope.description}</span>
              </li>
            ))}
          </ul>

          <p className={styles.never}>
            {t("never")}
          </p>
          <p className={styles.fine}>
            {t("stays")}
          </p>

          <div className={styles.actions}>
            <Button variant="ghost" onClick={() => void answer("cancel")} disabled={state.kind === "sending"}>
              {state.kind === "sending" && state.answer === "cancel" ? t("cancelling") : t("cancel")}
            </Button>
            <Button onClick={() => void answer("allow")} disabled={state.kind === "sending"}>
              {state.kind === "sending" && state.answer === "allow" ? t("connecting") : t("allow")}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );

  return (
    <main className={styles.page}>
      <div className={styles.stack}>
        {notice ? (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        ) : null}
        {waitingForClaude ? (
          <section className={styles.card} aria-busy="true">
            <p className={styles.copy}>{t("checkingClaude")}</p>
          </section>
        ) : linked ? (
          card
        ) : (
          <AuthGate title={t("signIn")}>{card}</AuthGate>
        )}
      </div>
    </main>
  );
}

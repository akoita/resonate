"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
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
        setState({ kind: "error", message: errorText(error, "This request could not be loaded. Start again from your assistant.") });
      });
    return () => {
      cancelled = true;
    };
  }, [token, uid, linked, waitingForClaude]);

  const answer = async (choice: "allow" | "cancel") => {
    if (state.kind !== "ready") return;
    if (!linked && !token) return;
    setState({ kind: "sending", request: state.request, answer: choice });
    try {
      const { redirectTo } = linked
        ? await answerAssistantSignInRequestWithClaude(uid, ticket, choice)
        : await answerAssistantSignInRequest(token!, uid, choice, claude.kind === "ready" ? ticket : null);
      const next = safeResumeUrl(redirectTo);
      if (!next) throw new Error("Resonate could not finish this sign-in. Start again from your assistant.");
      window.location.assign(next);
    } catch (error) {
      setState({ kind: "error", message: errorText(error, "Something went wrong. Try again from your assistant.") });
    }
  };

  if (!uid) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <h1 className={styles.title}>No sign-in request</h1>
          <p className={styles.copy}>Open this page from the assistant you want to connect.</p>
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
          {!linked && !sessionChecked ? "Checking your session…" : "Loading the request…"}
        </p>
      ) : null}

      {state.kind === "error" ? (
        <>
          <h1 className={styles.title}>Could not connect</h1>
          <p className={styles.copy} role="alert">{state.message}</p>
        </>
      ) : null}

      {state.kind === "ready" || state.kind === "sending" ? (
        <>
          <span className={styles.kicker}>Connect an assistant</span>
          <h1 className={styles.title}>
            Allow <span className={styles.client}>{state.request.client.name}</span> to use Resonate for you?
          </h1>
          {linked && claude.kind === "ready" ? (
            <p className={styles.copy}>
              Signed in with Claude{claude.request.claude.email ? <> as <strong>{claude.request.claude.email}</strong></> : null}.
            </p>
          ) : null}
          <p className={styles.copy}>
            {state.request.client.redirectHost ? (
              <>
                It will return to <strong>{state.request.client.redirectHost}</strong>.{" "}
              </>
            ) : null}
            Resonate has not reviewed this assistant. Only allow it if you started this from an assistant you trust.
          </p>

          <h2 className={styles.subtitle}>It will be able to</h2>
          <ul className={styles.scopes}>
            {state.request.scopes.map((scope) => (
              <li key={scope.scope} className={styles.scope}>
                <strong>{scope.label}</strong>
                <span>{scope.description}</span>
              </li>
            ))}
          </ul>

          <p className={styles.never}>
            It can never buy anything, pay, sign with your wallet or move money for you.
          </p>
          <p className={styles.fine}>
            It stays connected until you disconnect it in Settings, under Connected assistants.
          </p>

          <div className={styles.actions}>
            <Button variant="ghost" onClick={() => void answer("cancel")} disabled={state.kind === "sending"}>
              {state.kind === "sending" && state.answer === "cancel" ? "Cancelling…" : "Cancel"}
            </Button>
            <Button onClick={() => void answer("allow")} disabled={state.kind === "sending"}>
              {state.kind === "sending" && state.answer === "allow" ? "Connecting…" : "Allow"}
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
            <p className={styles.copy}>Checking your Claude sign-in…</p>
          </section>
        ) : linked ? (
          card
        ) : (
          <AuthGate title="Sign in to Resonate to connect your assistant">{card}</AuthGate>
        )}
      </div>
    </main>
  );
}

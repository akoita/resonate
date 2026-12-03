"use client";

import { useEffect, useState } from "react";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import {
  ApiRequestError,
  getAdminAssistants,
  revokeAdminAssistant,
  type AdminAssistantRow,
  type AdminAssistantWindow,
} from "../../../lib/api";
import { AdminStepUpCancelledError, withAdminStepUp } from "../../../lib/adminStepUp";
import AssistantsView, { type AssistantsState } from "./AssistantsView";

/**
 * #2863: connected assistants. Admins and operators read; only an admin can
 * revoke an assistant for everyone, after a fresh passkey confirmation. The
 * server enforces both rules.
 */
function ConnectedAssistants() {
  const { token, role, signMessage } = useAuth();
  const canView = role === "admin" || role === "operator";
  const canRevoke = role === "admin";

  const [windowDays, setWindowDays] = useState<AdminAssistantWindow>(30);
  const [showIdle, setShowIdle] = useState(false);
  const [reloads, setReloads] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; state: AssistantsState } | null>(null);
  const [pending, setPending] = useState<AdminAssistantRow | null>(null);
  const [busyClientId, setBusyClientId] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestKey = `${windowDays}|${reloads}`;

  useEffect(() => {
    if (!token || !canView) return;
    let cancelled = false;
    const finish = (state: AssistantsState) => {
      if (!cancelled) setLoaded({ key: requestKey, state });
    };
    getAdminAssistants(token, windowDays)
      .then((overview) => finish({ status: "ready", overview }))
      .catch((caught: unknown) => {
        if (caught instanceof ApiRequestError && caught.status === 403) {
          finish({ status: "forbidden" });
          return;
        }
        finish({
          status: "error",
          message: caught instanceof Error ? caught.message : "Something went wrong. Please try again.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token, canView, windowDays, requestKey]);

  const state: AssistantsState = !canView
    ? { status: "forbidden" }
    : loaded?.key === requestKey
      ? loaded.state
      : loaded?.state.status === "ready"
        ? { ...loaded.state, refreshing: true }
        : { status: "loading" };

  const confirmRevoke = async () => {
    const assistant = pending;
    if (!assistant || !token) return;
    setPending(null);
    setBusyClientId(assistant.clientId);
    setError(null);
    setSuccess(null);
    try {
      const result = await withAdminStepUp({ token, signMessage }, (proof) =>
        revokeAdminAssistant(token, assistant.clientId, proof),
      );
      setSuccess(
        `${assistant.name} no longer has access for ${result.revoked} ${result.revoked === 1 ? "listener" : "listeners"}. They can connect it again.`,
      );
      setReloads((count) => count + 1);
    } catch (caught) {
      if (caught instanceof AdminStepUpCancelledError) {
        setError("Nothing changed: the confirmation was cancelled.");
      } else {
        setError(caught instanceof Error ? caught.message : "The assistant could not be revoked. Please try again.");
      }
    } finally {
      setBusyClientId(null);
    }
  };

  return (
    <>
      <AssistantsView
        state={state}
        windowDays={windowDays}
        showIdle={showIdle}
        canRevoke={canRevoke}
        busyClientId={busyClientId}
        success={success}
        error={error}
        onWindowChange={setWindowDays}
        onShowIdleChange={setShowIdle}
        onRevoke={(assistant) => setPending(assistant)}
        onRetry={() => setReloads((count) => count + 1)}
      />
      <ConfirmDialog
        isOpen={Boolean(pending)}
        variant="danger"
        title={pending ? `Revoke ${pending.name} for everyone?` : "Revoke assistant"}
        message={
          pending
            ? `${pending.listeners} ${pending.listeners === 1 ? "listener loses" : "listeners lose"} this assistant's access at once, and its next call fails. Listeners can connect it again from their assistant. Your passkey will ask you to confirm.`
            : ""
        }
        confirmLabel="Revoke for everyone"
        onConfirm={confirmRevoke}
        onCancel={() => setPending(null)}
      />
    </>
  );
}

export default function AdminAssistantsPage() {
  return (
    <AuthGate title="Sign in with an admin or operator account to see connected assistants.">
      <ConnectedAssistants />
    </AuthGate>
  );
}

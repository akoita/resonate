"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import AuthGate from "../../../components/auth/AuthGate";
import { useAuth } from "../../../components/auth/AuthProvider";
import { useToast } from "../../../components/ui/Toast";
import { ArtistClaimCenter } from "../../../components/artist/ArtistClaimCenter";
import {
  canRequestManagementTransferRecovery,
  getArtistManagementAccess,
  getMyManagementRecoveries,
  getMyManagement,
  getReleaseManagementAccess,
  inviteManager,
  inviteManagementTransfer,
  narrowManagementGrant,
  respondToManagementGrant,
  respondToManagementTransfer,
  requestManagementTransferRecovery,
  type ManagementTransferRecovery,
  type ManagementScope,
  type MyManagement,
  type ResourceManagementAccess,
} from "../../../lib/api";
import type { Translator } from "../../../i18n/translator";
import { useKnownText } from "../../../i18n/CatalogProvider";

type OwnedResource = { kind: "artist" | "release"; id: string; name: string };

const RELEASE_SCOPES: { value: ManagementScope; labelKey: Parameters<Translator<"ArtistAccess">>[0] }[] = [
  { value: "CATALOG_READ", labelKey: "scope.viewManaged" },
  { value: "CATALOG_METADATA", labelKey: "scope.editTitle" },
  { value: "CATALOG_MEDIA", labelKey: "scope.replaceReleaseArtwork" },
  { value: "TRACK_METADATA", labelKey: "scope.editTracks" },
  { value: "TRACK_AUDIO", labelKey: "scope.replaceAudio" },
];

type ManagementFormState = {
  selectedKey: string;
  recipientEmail: string;
  scopes: ManagementScope[];
  allReleases: boolean;
  inviteExpiresAt: string;
  editingGrantId: string | null;
  editedScopes: ManagementScope[];
  editedExpiresAt: string;
};

const EMPTY_MANAGEMENT_FORM: ManagementFormState = {
  selectedKey: "",
  recipientEmail: "",
  scopes: ["CATALOG_READ", "CATALOG_METADATA"],
  allReleases: false,
  inviteExpiresAt: "",
  editingGrantId: null,
  editedScopes: [],
  editedExpiresAt: "",
};

export default function ArtistManagementPage() {
  const t = useTranslations("ArtistAccess");
  const locale = useLocale();
  const say = useKnownText();
  const tArtistClaim = useTranslations("ArtistClaim");
  const tCommon = useTranslations("Common");
  const { token, userId } = useAuth();
  const sessionScope = useMemo(() => token ? Symbol(userId ?? "management-session") : null, [token, userId]);
  const currentScopeRef = useRef(sessionScope);
  const { addToast } = useToast();
  const [managementSnapshot, setManagementSnapshot] = useState<{
    scope: symbol | null;
    data: MyManagement | null;
    loading: boolean;
    error: string | null;
  }>({ scope: null, data: null, loading: true, error: null });
  const [recoverySnapshot, setRecoverySnapshot] = useState<{
    scope: symbol | null;
    transfers: ManagementTransferRecovery[];
    loading: boolean;
    error: string | null;
  }>({ scope: null, transfers: [], loading: true, error: null });
  const [recoveryEvidenceSnapshot, setRecoveryEvidenceSnapshot] = useState<{
    scope: symbol | null;
    values: Record<string, string>;
  }>({ scope: null, values: {} });
  const [recoveryRequestErrorsSnapshot, setRecoveryRequestErrorsSnapshot] = useState<{
    scope: symbol | null;
    values: Record<string, string>;
  }>({ scope: null, values: {} });
  const managementView = sessionScope && managementSnapshot.scope === sessionScope
    ? managementSnapshot
    : { data: null, loading: Boolean(token), error: null };
  const recoveryView = sessionScope && recoverySnapshot.scope === sessionScope
    ? recoverySnapshot
    : { transfers: [], loading: Boolean(token), error: null };
  const data = managementView.data;
  const loading = managementView.loading;
  const error = managementView.error;
  const recoveryTransfers = recoveryView.transfers;
  const recoveryLoading = recoveryView.loading;
  const recoveryError = recoveryView.error;
  const recoveryEvidence = sessionScope && recoveryEvidenceSnapshot.scope === sessionScope
    ? recoveryEvidenceSnapshot.values
    : {};
  const recoveryRequestErrors = sessionScope && recoveryRequestErrorsSnapshot.scope === sessionScope
    ? recoveryRequestErrorsSnapshot.values
    : {};
  const setRecoveryEvidence = (update: React.SetStateAction<Record<string, string>>) => {
    setRecoveryEvidenceSnapshot((previous) => {
      const current = sessionScope && previous.scope === sessionScope ? previous.values : {};
      return { scope: sessionScope, values: typeof update === "function" ? update(current) : update };
    });
  };
  const setRecoveryRequestErrors = (update: React.SetStateAction<Record<string, string>>) => {
    setRecoveryRequestErrorsSnapshot((previous) => {
      const current = sessionScope && previous.scope === sessionScope ? previous.values : {};
      return { scope: sessionScope, values: typeof update === "function" ? update(current) : update };
    });
  };
  const [formSnapshot, setFormSnapshot] = useState<{ scope: symbol | null; value: ManagementFormState }>({
    scope: null,
    value: EMPTY_MANAGEMENT_FORM,
  });
  const form = sessionScope && formSnapshot.scope === sessionScope ? formSnapshot.value : EMPTY_MANAGEMENT_FORM;
  const { selectedKey, recipientEmail, scopes, allReleases, inviteExpiresAt, editingGrantId, editedScopes, editedExpiresAt } = form;
  const updateForm = (update: (previous: ManagementFormState) => ManagementFormState) => {
    if (currentScopeRef.current !== sessionScope) return;
    setFormSnapshot((previous) => {
      const current = sessionScope && previous.scope === sessionScope ? previous.value : EMPTY_MANAGEMENT_FORM;
      return { scope: sessionScope, value: update(current) };
    });
  };
  const setSelectedKey = (value: string) => updateForm((previous) => ({ ...previous, selectedKey: value }));
  const setRecipientEmail = (value: string) => updateForm((previous) => ({ ...previous, recipientEmail: value }));
  const setScopes = (value: React.SetStateAction<ManagementScope[]>) => updateForm((previous) => ({
    ...previous,
    scopes: typeof value === "function" ? value(previous.scopes) : value,
  }));
  const setAllReleases = (value: boolean) => updateForm((previous) => ({ ...previous, allReleases: value }));
  const setInviteExpiresAt = (value: string) => updateForm((previous) => ({ ...previous, inviteExpiresAt: value }));
  const setEditingGrantId = (value: string | null) => updateForm((previous) => ({ ...previous, editingGrantId: value }));
  const setEditedScopes = (value: React.SetStateAction<ManagementScope[]>) => updateForm((previous) => ({
    ...previous,
    editedScopes: typeof value === "function" ? value(previous.editedScopes) : value,
  }));
  const setEditedExpiresAt = (value: string) => updateForm((previous) => ({ ...previous, editedExpiresAt: value }));
  const [busySnapshot, setBusySnapshot] = useState<{ scope: symbol | null; value: boolean }>({ scope: null, value: false });
  const busy = Boolean(sessionScope && busySnapshot.scope === sessionScope && busySnapshot.value);
  const setBusy = (value: boolean) => setBusySnapshot({ scope: sessionScope, value });
  const [submittingRecoverySnapshot, setSubmittingRecoverySnapshot] = useState<{ scope: symbol | null; transferId: string | null }>({ scope: null, transferId: null });
  const submittingRecoveryTransferId = sessionScope && submittingRecoverySnapshot.scope === sessionScope
    ? submittingRecoverySnapshot.transferId
    : null;
  const [accessSnapshot, setAccessSnapshot] = useState<{
    scope: symbol | null;
    selectedKey: string;
    value: ResourceManagementAccess | null;
  }>({ scope: null, selectedKey: "", value: null });
  const access = sessionScope && accessSnapshot.scope === sessionScope && accessSnapshot.selectedKey === selectedKey
    ? accessSnapshot.value
    : null;
  const setAccess = (value: ResourceManagementAccess | null) => {
    setAccessSnapshot({ scope: sessionScope, selectedKey, value });
  };
  const managementLoadSequenceRef = useRef(0);
  const recoveryLoadSequenceRef = useRef(0);
  useLayoutEffect(() => {
    currentScopeRef.current = sessionScope;
    setFormSnapshot((previous) => previous.scope === sessionScope
      ? previous
      : { scope: sessionScope, value: EMPTY_MANAGEMENT_FORM });
    return () => { currentScopeRef.current = null; };
  }, [sessionScope]);

  const refreshRecoveryTransfers = useCallback(async () => {
    const requestScope = sessionScope;
    if (!token || !requestScope || currentScopeRef.current !== requestScope) {
      return;
    }
    const requestSequence = ++recoveryLoadSequenceRef.current;
    setRecoverySnapshot((previous) => ({
      scope: requestScope,
      transfers: previous.scope === requestScope ? previous.transfers : [],
      loading: true,
      error: null,
    }));
    try {
      const response = await getMyManagementRecoveries(token);
      if (currentScopeRef.current === requestScope && requestSequence === recoveryLoadSequenceRef.current) {
        setRecoverySnapshot({ scope: requestScope, transfers: response.transfers, loading: false, error: null });
      }
    } catch (reason) {
      if (currentScopeRef.current === requestScope && requestSequence === recoveryLoadSequenceRef.current) {
        setRecoverySnapshot((previous) => ({
          scope: requestScope,
          transfers: previous.scope === requestScope ? previous.transfers : [],
          loading: false,
          error: reason instanceof Error ? reason.message : t("error.transfers"),
        }));
      }
    }
  }, [sessionScope, token, t]);

  const refresh = useCallback(async () => {
    if (!token || !sessionScope || currentScopeRef.current !== sessionScope) return;
    const requestScope = sessionScope;
    const requestSequence = ++managementLoadSequenceRef.current;
    setManagementSnapshot((previous) => ({
      scope: requestScope,
      data: previous.scope === requestScope ? previous.data : null,
      loading: true,
      error: null,
    }));
    try {
      const next = await getMyManagement(token);
      if (currentScopeRef.current === requestScope && requestSequence === managementLoadSequenceRef.current) {
        setManagementSnapshot({ scope: requestScope, data: next, loading: false, error: null });
      }
    } catch (reason) {
      if (currentScopeRef.current === requestScope && requestSequence === managementLoadSequenceRef.current) {
        setManagementSnapshot((previous) => ({
          scope: requestScope,
          data: previous.scope === requestScope ? previous.data : null,
          loading: false,
          error: reason instanceof Error ? reason.message : t("error.access"),
        }));
      }
      throw reason;
    }
    await refreshRecoveryTransfers();
  }, [refreshRecoveryTransfers, sessionScope, token, t]);

  useEffect(() => {
    if (!token || !sessionScope) {
      ++managementLoadSequenceRef.current;
      ++recoveryLoadSequenceRef.current;
      setManagementSnapshot({ scope: null, data: null, loading: false, error: null });
      setRecoverySnapshot({ scope: null, transfers: [], loading: false, error: null });
      return;
    }
    void refresh().catch(() => undefined);
  }, [refresh, sessionScope, token]);

  const resources = useMemo<OwnedResource[]>(() => [
    ...(data?.ownedArtists ?? []).map((artist) => ({ kind: "artist" as const, id: artist.id, name: artist.name })),
    ...(data?.ownedReleases ?? []).map((release) => ({ kind: "release" as const, id: release.id, name: release.title })),
  ], [data]);
  const selected = resources.find((resource) => `${resource.kind}:${resource.id}` === selectedKey) ?? null;

  useEffect(() => {
    if (!token || !selected) {
      setAccessSnapshot({ scope: sessionScope, selectedKey, value: null });
      return;
    }
    const requestScope = sessionScope;
    const selectedResourceKey = `${selected.kind}:${selected.id}`;
    if (!requestScope) return;
    let active = true;
    const request = selected.kind === "artist"
      ? getArtistManagementAccess(token, selected.id)
      : getReleaseManagementAccess(token, selected.id);
    request.then((next) => {
      if (active) setAccessSnapshot({ scope: requestScope, selectedKey: selectedResourceKey, value: next });
    })
      .catch(() => {
        if (active) setAccessSnapshot({ scope: requestScope, selectedKey: selectedResourceKey, value: null });
      });
    return () => { active = false; };
  }, [selectedKey, sessionScope, token, selected]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    const requestScope = sessionScope;
    if (!token || !requestScope || busy || currentScopeRef.current !== requestScope) return;
    setBusy(true);
    try {
      await action();
      if (currentScopeRef.current !== requestScope) return;
      await refresh();
      if (currentScopeRef.current !== requestScope) return;
      if (selected) {
        const nextAccess = await (selected.kind === "artist"
          ? getArtistManagementAccess(token, selected.id)
          : getReleaseManagementAccess(token, selected.id)).catch(() => null);
        setAccess(nextAccess);
      }
      setEditingGrantId(null);
      addToast({ type: "success", title: success });
    } catch (reason) {
      if (currentScopeRef.current !== requestScope) return;
      addToast({
        type: "error",
        title: t("error.request"),
        message: reason instanceof Error ? reason.message : t("error.tryAgain"),
      });
    } finally {
      if (currentScopeRef.current === requestScope) setBusy(false);
    }
  };

  const invite = (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || !selected) return;
    const chosenScopes: ManagementScope[] = selected.kind === "artist" ? ["PROFILE_EDIT"] : scopes;
    if (!chosenScopes.length) return;
    void run(() => inviteManager(token, {
      recipientEmail: recipientEmail.trim(),
      ...(selected.kind === "artist" ? { artistId: selected.id } : { releaseId: selected.id }),
      scopes: chosenScopes,
      ...(inviteExpiresAt ? { expiresAt: new Date(inviteExpiresAt).toISOString() } : {}),
    }), t("done.invited"));
  };

  const editGrant = (grant: ResourceManagementAccess["grants"][number]) => {
    setEditingGrantId(grant.id);
    setEditedScopes(grant.scopes);
    setEditedExpiresAt(grant.expiresAt ? toLocalDateTime(grant.expiresAt) : "");
  };

  const saveGrant = (event: React.FormEvent, grant: ResourceManagementAccess["grants"][number]) => {
    event.preventDefault();
    if (!token || editedScopes.length === 0) return;
    const scopeChanged = editedScopes.length !== grant.scopes.length
      || editedScopes.some((scope) => !grant.scopes.includes(scope));
    const expiryChanged = editedExpiresAt !== (grant.expiresAt ? toLocalDateTime(grant.expiresAt) : "");
    if (!scopeChanged && !expiryChanged) return;
    if (expiryChanged && !editedExpiresAt) {
      addToast({ type: "error", title: t("chooseExpiry"), message: t("onlyShorten") });
      return;
    }
    void run(() => narrowManagementGrant(token, grant.id, {
      ...(scopeChanged ? { scopes: editedScopes } : {}),
      ...(expiryChanged ? { expiresAt: new Date(editedExpiresAt).toISOString() } : {}),
    }), t("done.updated"));
  };

  const transfer = () => {
    if (!token || !selected) return;
    void run(() => inviteManagementTransfer(token, {
      recipientEmail: recipientEmail.trim(),
      ...(selected.kind === "artist"
        ? { artistId: selected.id }
        : allReleases ? { allManagedReleases: true } : { releaseIds: [selected.id] }),
    }), t("done.transferSent"));
  };

  const submitRecoveryRequest = (event: React.FormEvent, transfer: ManagementTransferRecovery) => {
    event.preventDefault();
    const requestScope = sessionScope;
    if (!token || !requestScope || currentScopeRef.current !== requestScope || !canRequestManagementTransferRecovery(transfer)
      || submittingRecoveryTransferId === transfer.id) return;

    const evidence = recoveryEvidence[transfer.id] ?? "";
    const trimmedEvidence = evidence.trim();
    if (trimmedEvidence.length < 20 || trimmedEvidence.length > 4000) {
      setRecoveryRequestErrors((previous) => ({
        ...previous,
        [transfer.id]: tArtistClaim("error.length"),
      }));
      return;
    }

    setSubmittingRecoverySnapshot({ scope: requestScope, transferId: transfer.id });
    setRecoveryRequestErrors((previous) => ({ ...previous, [transfer.id]: "" }));
    void (async () => {
      try {
        await requestManagementTransferRecovery(token, transfer.id, trimmedEvidence);
        if (currentScopeRef.current !== requestScope) return;
        await refreshRecoveryTransfers();
        if (currentScopeRef.current !== requestScope) return;
        setRecoveryEvidence((previous) => ({ ...previous, [transfer.id]: "" }));
        addToast({
          type: "success",
          title: t("done.review"),
          message: t("done.reviewBody"),
        });
      } catch (reason) {
        if (currentScopeRef.current !== requestScope) return;
        const message = reason instanceof Error ? reason.message : t("error.recovery");
        setRecoveryRequestErrors((previous) => ({ ...previous, [transfer.id]: message }));
        addToast({ type: "error", title: t("error.recoveryTitle"), message });
      } finally {
        if (currentScopeRef.current === requestScope) setSubmittingRecoverySnapshot({ scope: requestScope, transferId: null });
      }
    })();
  };

  return (
    <AuthGate title={t("signIn")}>
      <main className="analytics-container" style={{ padding: "12px 0 64px" }}>
        <header className="analytics-header-section">
          <p className="artist-analytics-eyebrow">{t("kicker")}</p>
          <h1>{t("title")}</h1>
          <p className="analytics-muted">{t("lead")}</p>
        </header>

        {token && <ArtistClaimCenter key={token} token={token} />}

        {loading && <p role="status">{t("loading")}</p>}
        {error && <p role="alert">{say(error)} <button type="button" onClick={() => void refresh()}>{t("tryAgain")}</button></p>}
        {!loading && data && <>
          <section className="glass-panel" style={{ padding: 24, marginBottom: 24 }} aria-labelledby="pending-heading">
            <h2 id="pending-heading">{t("requests")}</h2>
            {data.pendingGrants.length === 0 && data.pendingTransfers.length === 0 && <p className="analytics-muted">{t("noRequests")}</p>}
            {data.pendingGrants.map((grant) => <div key={grant.id} className="artist-management-row">
              <div><strong>{grant.resourceName ?? t("invitation")}</strong><p className="analytics-muted">{grant.scopes.map((scope) => scopeLabel(scope, t)).join(", ")}</p></div>
              <div className="artist-management-actions">
                <button type="button" disabled={busy} onClick={() => token && void run(() => respondToManagementGrant(token, grant.id, "accept"), t("done.accepted"))}>{t("accept")}</button>
                <button type="button" disabled={busy} onClick={() => token && void run(() => respondToManagementGrant(token, grant.id, "decline"), t("done.declined"))}>{t("decline")}</button>
              </div>
            </div>)}
            {data.pendingTransfers.map((transfer) => <div key={transfer.id} className="artist-management-row">
              <div><strong>{t("transferOf", { isResourceType: (transfer.resourceType === "artist_profile") ? "yes" : "no" })}</strong>
                <ul className="artist-management-resource-list">{transfer.resources?.map((resource) => <li key={resource.id}>{resource.name}</li>)}</ul>
                <p className="analytics-muted">{t("transferMeta", { count: transfer.resourceIds.length })}</p>
              </div>
              <div className="artist-management-actions">
                <button type="button" disabled={busy} onClick={() => token && void run(() => respondToManagementTransfer(token, transfer.id, "accept"), t("done.transferAccepted"))}>{t("accept")}</button>
                <button type="button" disabled={busy} onClick={() => token && void run(() => respondToManagementTransfer(token, transfer.id, "decline"), t("done.transferDeclined"))}>{t("decline")}</button>
              </div>
            </div>)}
          </section>

          <section className="glass-panel" style={{ padding: 24, marginBottom: 24 }} aria-labelledby="accepted-transfers-heading">
            <h2 id="accepted-transfers-heading">{t("acceptedTransfers")}</h2>
            <p className="analytics-muted">
              {t("acceptedLead")}
            </p>
            {recoveryLoading && <p role="status">{t("loadingTransfers")}</p>}
            {recoveryError && <p role="alert">{recoveryError} <button type="button" onClick={() => void refreshRecoveryTransfers()}>{t("tryAgain")}</button></p>}
            {!recoveryLoading && !recoveryError && recoveryTransfers.length === 0 && <p className="analytics-muted">{t("noTransfers")}</p>}
            {!recoveryLoading && !recoveryError && recoveryTransfers.map((acceptedTransfer) => {
              const resourceNames = acceptedTransfer.resources.map((resource) => resource.name);
              const status = acceptedTransfer.recovery?.status;
              const canRequest = canRequestManagementTransferRecovery(acceptedTransfer);
              const statusMessage = status === "pending"
                ? t("recovery.pending")
                : status === "approved"
                  ? t("recovery.approved")
                  : status === "rejected"
                    ? t("recovery.rejected")
                    : null;
              return (
                <div key={acceptedTransfer.id} className="artist-management-row accepted-transfer-recovery">
                  <div>
                    <strong>{t("transferOf", { isResourceType: (acceptedTransfer.resourceType === "artist_profile") ? "yes" : "no" })}</strong>
                    <ul className="artist-management-resource-list">
                      {resourceNames.map((name, index) => <li key={`${acceptedTransfer.resourceIds[index] ?? name}-${index}`}>{name}</li>)}
                    </ul>
                    <p className="analytics-muted">{acceptedTransfer.acceptedAt
                      ? t("acceptedOn", { value: new Date(acceptedTransfer.acceptedAt).toLocaleString(locale) })
                      : t("acceptedUnknown")}</p>
                    {statusMessage && <p className="analytics-muted" role="status">
                      {statusMessage}{acceptedTransfer.recovery?.reviewedAt ? t("reviewedOn", { value: new Date(acceptedTransfer.recovery.reviewedAt).toLocaleString(locale) }) : ""}
                    </p>}
                    {canRequest ? <form className="artist-management-form" onSubmit={(event) => submitRecoveryRequest(event, acceptedTransfer)}>
                      {status === "rejected" && <p className="analytics-muted">{t("newEvidence")}</p>}
                      <label className="artist-management-field">{t("evidence")}
                        <textarea
                          required
                          minLength={20}
                          maxLength={4000}
                          rows={5}
                          value={recoveryEvidence[acceptedTransfer.id] ?? ""}
                          onChange={(event) => setRecoveryEvidence((previous) => ({ ...previous, [acceptedTransfer.id]: event.target.value }))}
                          aria-describedby={`recovery-evidence-hint-${acceptedTransfer.id}`}
                        />
                      </label>
                      <p id={`recovery-evidence-hint-${acceptedTransfer.id}`} className="analytics-muted">{t("evidenceHint")}</p>
                      {recoveryRequestErrors[acceptedTransfer.id] && <p role="alert">{recoveryRequestErrors[acceptedTransfer.id]}</p>}
                      <button type="submit" disabled={submittingRecoveryTransferId === acceptedTransfer.id}>
                        {submittingRecoveryTransferId === acceptedTransfer.id ? t("sending") : t("requestReview")}
                      </button>
                    </form> : (!statusMessage || status === "rejected") && <p className="analytics-muted">{t("notEligible")}</p>}
                  </div>
                </div>
              );
            })}
          </section>

          <section className="glass-panel" style={{ padding: 24, marginBottom: 24 }} aria-labelledby="owned-heading">
            <h2 id="owned-heading">{t("yours")}</h2>
            {resources.length === 0 && <p className="analytics-muted">{t("none")}</p>}
            {resources.length > 0 && <label className="artist-management-field">{t("choose")}
              <select value={selectedKey} onChange={(event) => { setSelectedKey(event.target.value); setAccess(null); setAllReleases(false); }}>
                <option value="">{t("select")}</option>
                {resources.map((resource) => <option key={`${resource.kind}:${resource.id}`} value={`${resource.kind}:${resource.id}`}>
                  {resource.kind === "artist" ? t("profile") : t("release")}: {resource.name}
                </option>)}
              </select>
            </label>}

            {selected && <>
              <p className="analytics-muted">{t("invitationScope")}</p>
              <form onSubmit={invite} className="artist-management-form">
                <label className="artist-management-field">{t("email")}
                  <input type="email" required value={recipientEmail} onChange={(event) => setRecipientEmail(event.target.value)} placeholder={t("emailPlaceholder")} />
                </label>
                {selected.kind === "artist" ? <p>{t("profileOnly")}</p> : <fieldset>
                  <legend>{t("permissions")}</legend>
                  {RELEASE_SCOPES.map((scope) => <label key={scope.value} className="artist-management-checkbox">
                    <input type="checkbox" checked={scopes.includes(scope.value)} onChange={(event) => setScopes((previous) => event.target.checked ? [...previous, scope.value] : previous.filter((item) => item !== scope.value))} />
                    {t(scope.labelKey)}
                  </label>)}
                </fieldset>}
                <label className="artist-management-field">{t("expires")}
                  <input type="datetime-local" value={inviteExpiresAt} onChange={(event) => setInviteExpiresAt(event.target.value)} min={toLocalDateTime(new Date().toISOString())} />
                </label>
                <button type="submit" disabled={busy || (selected.kind === "release" && scopes.length === 0)}>{t("send")}</button>
              </form>

              <div className="artist-management-transfer">
                <h3>{t("transfer")}</h3>
                <p className="analytics-muted">{t("transferBody")}</p>
                {selected.kind === "release" && <label className="artist-management-checkbox">
                  <input type="checkbox" checked={allReleases} onChange={(event) => setAllReleases(event.target.checked)} />
                  {t("transferAll")}
                </label>}
                <button type="button" disabled={busy || !recipientEmail.trim()} onClick={transfer}>{t("transferSend")}</button>
              </div>

              {access?.currentUserAccess.isOwner && <div className="artist-management-grants">
                <h3>{t("history", { name: selected.name })}</h3>
                {access.grants.length === 0 && <p className="analytics-muted">{t("noInvitations")}</p>}
                {access.grants.map((grant) => {
                  const expired = !!grant.expiresAt && new Date(grant.expiresAt).getTime() <= Date.now();
                  return <div key={grant.id} className="artist-management-row">
                  <div><strong>{grant.granteeEmail ?? t("invitedAccount")}</strong><p className="analytics-muted">{expired && grant.status === "active" ? t("status.expired") : grantStatus(grant.status, t)} · {grant.scopes.map((scope) => scopeLabel(scope, t)).join(", ")}{grant.expiresAt ? t("expiresOn", { value: new Date(grant.expiresAt).toLocaleString(locale) }) : t("noExpiry")}</p>
                    {editingGrantId === grant.id && <form className="artist-management-form" onSubmit={(event) => saveGrant(event, grant)}>
                      <fieldset><legend>{t("keep")}</legend>
                        {(selected.kind === "artist" ? [{ value: "PROFILE_EDIT" as ManagementScope, labelKey: "scope.profile" as const }] : RELEASE_SCOPES)
                          .filter((scope) => grant.scopes.includes(scope.value))
                          .map((scope) => <label key={scope.value} className="artist-management-checkbox"><input type="checkbox" checked={editedScopes.includes(scope.value)} onChange={(event) => setEditedScopes((previous) => event.target.checked ? [...previous, scope.value] : previous.filter((item) => item !== scope.value))} />{t(scope.labelKey)}</label>)}
                      </fieldset>
                      <label className="artist-management-field">{t("endBy")}
                        <input type="datetime-local" value={editedExpiresAt} onChange={(event) => setEditedExpiresAt(event.target.value)} min={toLocalDateTime(new Date().toISOString())} max={grant.expiresAt ? toLocalDateTime(grant.expiresAt) : undefined} />
                      </label>
                      <p className="analytics-muted">{t("editNote")}</p>
                      <div className="artist-management-actions"><button type="submit" disabled={busy || editedScopes.length === 0}>{t("save")}</button><button type="button" onClick={() => setEditingGrantId(null)}>{tCommon("cancel")}</button></div>
                    </form>}
                  </div>
                  {(grant.status === "pending" || grant.status === "active") && <div className="artist-management-actions">{grant.status === "active" && !expired && <button type="button" disabled={busy} onClick={() => editGrant(grant)}>{t("edit")}</button>}<button type="button" disabled={busy} onClick={() => token && void run(() => respondToManagementGrant(token, grant.id, "revoke"), t("done.revoked"))}>{t("revoke")}</button></div>}
                </div>;})}
              </div>}
            </>}
          </section>

          {data.outgoingTransfers.length > 0 && <section className="glass-panel" style={{ padding: 24, marginBottom: 24 }} aria-label={t("sent")}>
            <h2>{t("sent")}</h2>
            {data.outgoingTransfers.map((transfer) => <div key={transfer.id} className="artist-management-row">
              <div><strong>{transfer.recipientEmail ?? t("recipient")}</strong><p className="analytics-muted">{t("pendingTransfer", { map: transfer.resources?.map((resource) => resource.name).join(", ") || t("resourceCount", { count: transfer.resourceIds.length }) })}</p></div>
              <button type="button" disabled={busy} onClick={() => token && void run(() => respondToManagementTransfer(token, transfer.id, "cancel"), t("done.cancelled"))}>{tCommon("cancel")}</button>
            </div>)}
          </section>}

          {(data.managedArtists.length > 0 || data.managedReleases.length > 0) && <section className="glass-panel" style={{ padding: 24 }} aria-label={t("delegatedLabel")}>
            <h2>{t("delegated")}</h2>
            {data.managedArtists.map((artist) => <p key={artist.id}><Link href={`/artist/${encodeURIComponent(artist.id)}`}>{artist.name}</Link> <span className="analytics-muted">{t("profileEdit", { isSource: (artist.source === "approved_claim") ? "yes" : "no" })}</span></p>)}
            {data.managedReleases.map((release) => <p key={release.id}><Link href={`/release/${encodeURIComponent(release.id)}`}>{release.title}</Link> <span className="analytics-muted">· {release.scopes?.map((scope) => scopeLabel(scope, t)).join(", ")}</span></p>)}
          </section>}
        </>}
        <style jsx>{`
          .artist-management-row { display: flex; align-items: center; justify-content: space-between; gap: 18px; border-top: 1px solid rgba(255,255,255,.1); padding: 16px 0; }
          .artist-management-grants .artist-management-row { align-items: flex-start; }
          .artist-management-row p { margin: 4px 0 0; }
          .artist-management-resource-list { max-height: 160px; overflow-y: auto; margin: 6px 0; padding-left: 20px; }
          .artist-management-actions { display: flex; gap: 8px; }
          .artist-management-form { display: grid; gap: 16px; max-width: 560px; margin: 18px 0; }
          .artist-management-field { display: grid; gap: 8px; max-width: 560px; }
          .artist-management-field input, .artist-management-field select, .artist-management-field textarea { width: 100%; min-height: 44px; border-radius: 10px; padding: 10px; color: var(--r-on-surface); background: var(--r-surface-container, #2B2B2B); border: 1px solid rgba(255,255,255,.2); font: inherit; }
          .artist-management-form fieldset { display: grid; gap: 3px; border: 1px solid rgba(255,255,255,.15); border-radius: 10px; padding: 8px 14px 12px; margin: 0; }
          .artist-management-form legend { color: var(--r-on-surface); padding: 0 5px; font-weight: 600; }
          .artist-management-checkbox { display: flex; align-items: center; gap: 10px; min-height: 42px; }
          .artist-management-checkbox input { width: 18px; height: 18px; }
          .artist-management-transfer, .artist-management-grants { border-top: 1px solid rgba(255,255,255,.1); margin-top: 24px; padding-top: 18px; }
          button { min-height: 44px; padding: 9px 15px; border-radius: 10px; border: 1px solid rgba(255,255,255,.2); color: var(--r-on-surface); background: var(--r-surface-container, #2B2B2B); cursor: pointer; }
          button:disabled { opacity: .5; cursor: not-allowed; }
          @media (max-width: 640px) { .artist-management-row { align-items: stretch; flex-direction: column; } .artist-management-actions { flex-wrap: wrap; } }
        `}</style>
      </main>
    </AuthGate>
  );
}

function grantStatus(status: string, t: Translator<"ArtistAccess">) {
  switch (status) {
    case "pending":
    case "active":
    case "expired":
    case "declined":
    case "revoked":
    case "superseded":
      return t(`status.${status}`);
    default:
      return status;
  }
}

function scopeLabel(scope: ManagementScope, t: Translator<"ArtistAccess">) {
  return {
    PROFILE_EDIT: t("scope.profile"),
    CATALOG_READ: t("scope.view"),
    CATALOG_METADATA: t("scope.editTitle"),
    CATALOG_MEDIA: t("scope.replaceArtwork"),
    TRACK_METADATA: t("scope.editTrackDetails"),
    TRACK_AUDIO: t("scope.replaceAudio"),
  }[scope];
}

function toLocalDateTime(value: string): string {
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

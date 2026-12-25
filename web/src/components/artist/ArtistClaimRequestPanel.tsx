"use client";
import { useTranslations } from "next-intl";

import { useEffect, useId, useRef, useState } from "react";
import { ApiRequestError, submitArtistClaim, type ArtistClaim } from "../../lib/api";
import { useToast } from "../ui/Toast";
import { Button } from "../ui/Button";
import type { Translator } from "../../i18n/translator";
import { activeLocale } from "../../i18n/format";

export const CLAIM_EVIDENCE_MIN = 20;
export const CLAIM_EVIDENCE_MAX = 4000;

type ArtistClaimRequestPanelProps = {
  artistId: string;
  artistName: string;
  token: string;
  /** The viewer's latest claim, already filtered to this artist. */
  claim: Pick<ArtistClaim, "status" | "createdAt"> | null;
  onSubmitted: (claim: ArtistClaim) => void;
};

function apiErrorText(error: ApiRequestError): string {
  const parts: string[] = [error.message];
  const details = error.details;
  if (details && typeof details === "object" && "message" in details) {
    const message = (details as { message?: unknown }).message;
    if (typeof message === "string") parts.push(message);
    if (Array.isArray(message)) parts.push(message.filter((m) => typeof m === "string").join(" "));
  }
  return parts.join(" ").toLowerCase();
}

/** Maps a claim-submission failure to plain-language copy for the claimant. */
export function claimSubmitErrorMessage(error: unknown, t: Translator<"ArtistClaim">): string {
  if (error instanceof ApiRequestError) {
    switch (error.status) {
      case 409:
        if (apiErrorText(error).includes("at most 5 pending artist claims")) {
          return t("error.five");
        }
        return apiErrorText(error).includes("pending")
          ? t("error.pending")
          : t("error.unavailable");
      case 400:
        return t("error.length");
      case 401:
        return t("error.session");
      case 404:
        return t("error.gone");
      case 429:
        return t("error.tooMany");
      default:
        break;
    }
  }
  return t("error.failed");
}

function formatClaimDate(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(activeLocale(), { year: "numeric", month: "short", day: "numeric" });
}

/** Evidence request for an explicitly selected profile in the signed-in workspace. */
export function ArtistClaimRequestPanel({
  artistId,
  artistName,
  token,
  claim,
  onSubmitted,
}: ArtistClaimRequestPanelProps) {
  const tCommon = useTranslations("Common");
  const { addToast } = useToast();
  const tClaim = useTranslations("ArtistClaim");
  const baseId = useId();
  const headingId = `${baseId}-heading`;
  const evidenceId = `${baseId}-evidence`;
  const helpId = `${baseId}-help`;
  const counterId = `${baseId}-counter`;
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [expanded, setExpanded] = useState(false);
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (expanded) textareaRef.current?.focus();
  }, [expanded]);

  if (claim?.status === "pending") {
    const submittedOn = formatClaimDate(claim.createdAt);
    return (
      <section className="artist-claim artist-claim--pending" aria-labelledby={headingId}>
        <div className="artist-claim__header">
          <h2 id={headingId} className="artist-claim__title">{tClaim("yourClaim", { artistName })}</h2>
          <span className="artist-claim__status">{tClaim("pending")}</span>
        </div>
        <p className="artist-claim__text">
          {tClaim("received", { isSubmittedOn: (submittedOn) ? "yes" : "no", submittedOn: submittedOn ?? "" })}
        </p>
      </section>
    );
  }

  if (claim?.status === "approved") {
    return (
      <section className="artist-claim artist-claim--approved" aria-labelledby={headingId}>
        <div className="artist-claim__header">
          <h2 id={headingId} className="artist-claim__title">{tClaim("yourRequest", { artistName })}</h2>
          <span className="artist-claim__status">{tClaim("approved")}</span>
        </div>
        <p className="artist-claim__text">{tClaim("approvedBody")}</p>
      </section>
    );
  }

  const retry = claim?.status === "rejected" || claim?.status === "revoked";
  const trimmedLength = evidence.trim().length;
  const tooShort = trimmedLength < CLAIM_EVIDENCE_MIN;

  const collapse = () => {
    setExpanded(false);
    setError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || busy || tooShort) return;
    setBusy(true);
    setError(null);
    try {
      const request = await submitArtistClaim(token, artistId, evidence);
      onSubmitted(request);
      setEvidence("");
      setExpanded(false);
      addToast({
        type: "success",
        title: tClaim("submitted"),
        message: tClaim("submittedBody"),
      });
    } catch (err) {
      setError(claimSubmitErrorMessage(err, tClaim));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="artist-claim" aria-labelledby={headingId}>
      <div className="artist-claim__header">
        <h2 id={headingId} className="artist-claim__title">{tClaim("requestAccess", { artistName })}</h2>
      </div>
      <p className="artist-claim__text">
        {tClaim("fromCredits")}
      </p>
      {claim?.status === "rejected" ? (
        <p className="artist-claim__text artist-claim__text--notice">
          {tClaim("notApproved")}
        </p>
      ) : null}
      {claim?.status === "revoked" ? (
        <p className="artist-claim__text artist-claim__text--notice">
          {tClaim("revoked")}
        </p>
      ) : null}

      {!expanded ? (
        <div className="artist-claim__actions">
          <Button
            type="button"
            variant="ghost"
            className="artist-claim__cta"
            aria-expanded={false}
            onClick={() => setExpanded(true)}
          >
            {retry ? tClaim("newEvidence") : tClaim("continue")}
          </Button>
        </div>
      ) : (
        <form className="artist-claim__form" onSubmit={(event) => void handleSubmit(event)}>
          <label htmlFor={evidenceId} className="artist-claim__label">
            {tClaim("evidence")}
          </label>
          <p id={helpId} className="artist-claim__help">
            {tClaim("evidenceBody", { artistName })}
          </p>
          <textarea
            ref={textareaRef}
            id={evidenceId}
            className="ui-input artist-claim__textarea"
            value={evidence}
            onChange={(event) => setEvidence(event.target.value)}
            aria-describedby={`${helpId} ${counterId}`}
            maxLength={CLAIM_EVIDENCE_MAX}
            rows={4}
            disabled={busy}
          />
          <p
            id={counterId}
            className={`artist-claim__counter${tooShort ? " artist-claim__counter--short" : ""}`}
            aria-live="polite"
          >
            {tooShort
              ? tClaim("charactersNeeded", { count: CLAIM_EVIDENCE_MIN - trimmedLength })
              : tClaim("characterCount", { count: trimmedLength, max: CLAIM_EVIDENCE_MAX })}
          </p>
          <p className="artist-claim__scope">
            {tClaim("scope")}
          </p>
          {error ? (
            <p className="artist-claim__error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="artist-claim__actions">
            <Button type="submit" disabled={busy || tooShort}>
              {busy ? tClaim("submitting") : tClaim("submit")}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={collapse}>
              {tCommon("cancel")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

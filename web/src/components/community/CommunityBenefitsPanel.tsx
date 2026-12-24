"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  getMyCommunityBenefits,
  redeemCommunityBenefit,
  type CommunityBenefit,
  type CommunityBenefitsResponse,
} from "../../lib/api";
import { Button } from "../ui/Button";
import { registerVisibleInterval } from "../../lib/visibleInterval";
import { activeLocale } from "../../i18n/format";

const BENEFITS_REFRESH_MS = 5 * 60_000;

type ToastFn = (toast: { type: "success" | "error" | "info" | "warning"; title: string; message?: string }) => void;

type Props = {
  token: string | null | undefined;
  addToast: ToastFn;
};

type CommunityBenefitsContentProps = {
  response: CommunityBenefitsResponse | null;
  loading: boolean;
  error: string | null;
  redeemingId: string | null;
  actionsDisabled?: boolean;
  onRedeem: (benefit: CommunityBenefit) => void;
};

export type CommunityBenefitState = "redeemable" | "redeemed" | "locked" | "unavailable";

export function communityBenefitState(benefit: CommunityBenefit): CommunityBenefitState {
  if (benefit.redeemed) return "redeemed";
  if (benefit.eligible && benefit.redeemable) return "redeemable";
  if (!benefit.eligible) return "locked";
  return "unavailable";
}

export function communityBenefitTypeLabel(type: string) {
  const labels: Record<string, string> = {
    room_access: "Room access",
    discount: "Discount",
    early_access: "Early access",
    fee_discount: "Fee discount",
    drop_priority: "Drop priority",
    ticket_priority: "Ticket priority",
    remix_eligibility: "Remix eligibility",
  };
  return labels[type] ?? "Benefit";
}

export function communityBenefitStatusCopy(benefit: CommunityBenefit) {
  const state = communityBenefitState(benefit);
  if (state === "redeemable") {
    return {
      label: "Unlocked",
      body: "Your eligibility was checked privately. You can claim this benefit now.",
    };
  }
  if (state === "redeemed") {
    return {
      label: "Redeemed",
      body: benefit.redeemedAt
        ? `Redeemed ${formatBenefitDate(benefit.redeemedAt)}.`
        : "This benefit has already been redeemed.",
    };
  }
  if (state === "locked") {
    return {
      label: "Locked",
      body: "Not currently available for this account. Proof details stay private.",
    };
  }
  return {
    label: "Unavailable",
    body: "This benefit is not currently claimable.",
  };
}

export function partitionCommunityBenefits(benefits: CommunityBenefit[]) {
  return {
    redeemable: benefits.filter((benefit) => communityBenefitState(benefit) === "redeemable"),
    redeemed: benefits.filter((benefit) => communityBenefitState(benefit) === "redeemed"),
    locked: benefits.filter((benefit) => communityBenefitState(benefit) === "locked"),
    unavailable: benefits.filter((benefit) => communityBenefitState(benefit) === "unavailable"),
  };
}

function formatBenefitDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(activeLocale(), { month: "short", day: "numeric", year: "numeric" }).format(date);
}

export function applyCommunityBenefitRedemption(benefits: CommunityBenefit[], next: CommunityBenefit) {
  return benefits.map((benefit) => (benefit.id === next.id ? next : benefit));
}

export function shouldApplyCommunityBenefitList(
  requestId: number,
  latestRequestId: number,
  requestMutationVersion: number,
  latestMutationVersion: number,
) {
  return requestId === latestRequestId && requestMutationVersion === latestMutationVersion;
}

export default function CommunityBenefitsPanel({ token, addToast }: Props) {
  const [response, setResponse] = useState<CommunityBenefitsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [redeemingId, setRedeemingId] = useState<string | null>(null);
  const listRequestIdRef = useRef(0);
  const mutationVersionRef = useRef(0);

  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!token) return;
    const requestId = listRequestIdRef.current + 1;
    const requestMutationVersion = mutationVersionRef.current;
    listRequestIdRef.current = requestId;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    try {
      const nextResponse = await getMyCommunityBenefits(token);
      if (shouldApplyCommunityBenefitList(
        requestId,
        listRequestIdRef.current,
        requestMutationVersion,
        mutationVersionRef.current,
      )) {
        setResponse(nextResponse);
      }
    } catch {
      // A background refresh fails silently; what is on screen stays.
      if (quiet) return;
      if (requestId === listRequestIdRef.current) {
        setError("Could not load your perks. They will load again shortly.");
        addToast({
          type: "error",
          title: "Perks unavailable",
          message: "They will load again in a few minutes.",
        });
      }
    } finally {
      if (requestId === listRequestIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!token) {
      listRequestIdRef.current += 1;
      mutationVersionRef.current += 1;
      setResponse(null);
      setLoading(false);
      setError(null);
      setRedeemingId(null);
      return;
    }
    listRequestIdRef.current += 1;
    mutationVersionRef.current += 1;
    setResponse(null);
    setError(null);
    setRedeemingId(null);
    void load();
    // No Refresh button: re-read every few minutes while the tab is visible,
    // and once when the listener comes back to it.
    return registerVisibleInterval(() => void load({ quiet: true }), BENEFITS_REFRESH_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- token changes are the reload boundary.
  }, [token]);

  const handleRedeem = async (benefit: CommunityBenefit) => {
    if (!token) return;
    setRedeemingId(benefit.id);
    try {
      const redemption = await redeemCommunityBenefit(token, benefit.id);
      mutationVersionRef.current += 1;
      setResponse((current) => current
        ? { ...current, benefits: applyCommunityBenefitRedemption(current.benefits, redemption.benefit) }
        : current);
      addToast({
        type: "success",
        title: redemption.idempotent ? "Benefit already claimed" : "Benefit claimed",
        message: redemption.idempotent
          ? "This claim was already recorded for your account."
          : "Your community benefit redemption is recorded.",
      });
    } catch {
      addToast({
        type: "error",
        title: "Claim failed",
        message: "Your eligibility stays private. Refresh and try again.",
      });
    } finally {
      setRedeemingId(null);
    }
  };

  return (
    <CommunityBenefitsContent
      response={response}
      loading={loading}
      error={error}
      redeemingId={redeemingId}
      actionsDisabled={loading}
      onRedeem={handleRedeem}
    />
  );
}

/** One plain sentence on what claiming reveals, from the listener's own settings. */
export function communityBenefitPrivacyNote(privacy: CommunityBenefitsResponse["privacy"] | undefined) {
  if (privacy?.walletAddressVisible || privacy?.ownershipDisplayVisible) {
    return "Claiming stays private. Your profile settings currently show your wallet or collection to others.";
  }
  return "Claiming stays private: nobody sees your wallet or what you own.";
}

export function CommunityBenefitsContent({
  response,
  loading,
  error,
  redeemingId,
  actionsDisabled = false,
  onRedeem,
}: CommunityBenefitsContentProps) {
  const grouped = useMemo(
    () => partitionCommunityBenefits(response?.benefits ?? []),
    [response],
  );
  const totalBenefits = response?.benefits.length ?? 0;

  // Nothing to show yet: one quiet line instead of a whole panel.
  if (!error && totalBenefits === 0) {
    return (
      <div className="community-perks-strip" aria-busy={loading}>
        <span className="community-perks-strip__icon" aria-hidden>
          <span className="ms-icon">workspace_premium</span>
        </span>
        <p>
          <strong>{loading && !response ? "Checking your perks..." : "No perks unlocked yet"}</strong>
          <span>
            When an artist offers perks to their listeners, the ones you qualify for show up here.
            {" "}
            {communityBenefitPrivacyNote(response?.privacy)}
          </span>
        </p>
      </div>
    );
  }

  return (
    <div className="community-benefits" aria-busy={loading}>
      <div className="community-benefits__header">
        <span className="community-perks-strip__icon" aria-hidden>
          <span className="ms-icon">workspace_premium</span>
        </span>
        <div>
          <h2>Your perks</h2>
          <p>{communityBenefitPrivacyNote(response?.privacy)}</p>
        </div>
      </div>

      {error ? (
        <div className="listener-cohorts-state listener-cohorts-state--locked">
          <strong>Perks unavailable</strong>
          <p>{error}</p>
        </div>
      ) : null}

      {grouped.redeemable.length > 0 ? (
        <BenefitGroup
          title="Ready to claim"
          benefits={grouped.redeemable}
          redeemingId={redeemingId}
          actionsDisabled={actionsDisabled}
          onRedeem={onRedeem}
        />
      ) : null}

      {grouped.redeemed.length > 0 ? (
        <BenefitGroup
          title="Claimed"
          benefits={grouped.redeemed}
          redeemingId={redeemingId}
          actionsDisabled={actionsDisabled}
          onRedeem={onRedeem}
        />
      ) : null}

      {[...grouped.unavailable, ...grouped.locked].length > 0 ? (
        <BenefitGroup
          title="Not currently claimable"
          benefits={[...grouped.unavailable, ...grouped.locked]}
          redeemingId={redeemingId}
          actionsDisabled={actionsDisabled}
          onRedeem={onRedeem}
        />
      ) : null}
    </div>
  );
}

function BenefitGroup({
  title,
  benefits,
  redeemingId,
  actionsDisabled,
  onRedeem,
}: {
  title: string;
  benefits: CommunityBenefit[];
  redeemingId: string | null;
  actionsDisabled: boolean;
  onRedeem: (benefit: CommunityBenefit) => void;
}) {
  return (
    <section className="community-benefits__group" aria-label={title}>
      <h3>
        {title}
        <span className="community-benefits__group-count">{benefits.length}</span>
      </h3>
      <div className="community-benefits__grid">
        {benefits.map((benefit) => (
          <BenefitCard
            key={benefit.id}
            benefit={benefit}
            busy={redeemingId === benefit.id}
            actionsDisabled={actionsDisabled}
            onRedeem={onRedeem}
          />
        ))}
      </div>
    </section>
  );
}

function BenefitCard({
  benefit,
  busy,
  actionsDisabled,
  onRedeem,
}: {
  benefit: CommunityBenefit;
  busy: boolean;
  actionsDisabled: boolean;
  onRedeem: (benefit: CommunityBenefit) => void;
}) {
  const state = communityBenefitState(benefit);
  const status = communityBenefitStatusCopy(benefit);

  return (
    <article className={`community-benefit-card community-benefit-card--${state}`}>
      <div className="community-benefit-card__topline">
        <span className={`community-benefit-card__status community-benefit-card__status--${state}`}>
          {status.label}
        </span>
        <span>{communityBenefitTypeLabel(benefit.benefitType)}</span>
      </div>
      <div>
        <h4>{benefit.title}</h4>
        {benefit.description ? <p>{benefit.description}</p> : null}
      </div>
      <p className="community-benefit-card__state-copy">{status.body}</p>
      {benefit.artistId ? (
        <small className="community-benefit-card__artist">Artist benefit</small>
      ) : (
        <small className="community-benefit-card__artist">Community-wide benefit</small>
      )}
      <div className="community-benefit-card__actions">
        {state === "redeemable" ? (
          <Button onClick={() => onRedeem(benefit)} disabled={busy || actionsDisabled}>
            {busy ? null : <span className="ms-icon" aria-hidden>redeem</span>}
            {busy ? "Claiming..." : "Claim benefit"}
          </Button>
        ) : null}
      </div>
    </article>
  );
}

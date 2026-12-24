"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  campaignTrustState,
  campaignTerms,
  campaignFeeNotice,
  campaignDisputeView,
  refundDisclosure,
  type Campaign,
} from "../../lib/shows";
import { CampaignTrustBadge } from "./CampaignTrustBadge";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";

interface Props {
  campaign: Campaign;
}

function humanizeAuthority(status: string, t: Translator<"ShowTrust">): string {
  switch (status) {
    case "artist_authorized":
      return t("authority.artist");
    case "trusted_source_authorized":
      return t("authority.team");
    case "artist_acknowledged":
      return t("authority.seen");
    case "human_verified":
      return t("authority.checked");
    case "rejected":
      return t("authority.declined");
    case "revoked":
      return t("authority.withdrawn");
    case "expired":
      return t("authority.expired");
    case "none":
      return t("authority.none");
    default:
      return status.replaceAll("_", " ");
  }
}

function humanizeBeneficiaryType(type: string | null | undefined, t: Translator<"ShowTrust">): string {
  switch (type) {
    case "split_contract":
      return t("paid.split");
    case "multisig":
      return t("paid.shared");
    default:
      return t("paid.artist");
  }
}

/**
 * #949: fan-facing trust state + immutable terms + authority/beneficiary
 * summary, shown before pledge signing. Renders only non-sensitive data (the
 * public DTO already withholds authority evidence/credential ids); the
 * beneficiary address is public on-chain data and is masked for display.
 */
export function CampaignTrustPanel({ campaign }: Props) {
  const say = useKnownText();
  const locale = useLocale();
  const t = useTranslations("ShowTrust");
  const trust = campaignTrustState(campaign);
  const terms = campaignTerms(campaign, { locale, say });
  const feeNotice = campaignFeeNotice(campaign);
  const refundNotice = refundDisclosure(campaign);
  const dispute = campaignDisputeView(campaign);
  // Only surface the dispute row when there's something to say: an active or
  // resolved dispute, or an open post-fulfillment dispute window.
  const showDispute = dispute.status !== "none" || dispute.windowOpen;
  // A term the campaign has not set yet reads as missing, not as a dash.
  const knownTerms = terms.filter((term) => term.value && term.value !== "—");

  return (
    <section
      className="campaign-trust"
      aria-label={t("label")}
      data-trust={trust.key}
    >
      <div className="campaign-trust__header">
        <CampaignTrustBadge campaign={campaign} />
        <p className="campaign-trust__description">{say(trust.description)}</p>
      </div>

      <div className="campaign-trust__authority">
        <span className="campaign-trust__authority-label">{t("approval")}</span>
        <span className="campaign-trust__authority-value">
          {humanizeAuthority(campaign.artistAuthorityStatus, t)}
        </span>
        {campaign.beneficiaryAddress ? (
          <>
            <span className="campaign-trust__authority-label">{t("paidOutTo")}</span>
            {/* Who receives the money, in words. The address itself is on the
                public ledger the funding card links to. */}
            <span className="campaign-trust__authority-value">
              {humanizeBeneficiaryType(campaign.beneficiaryType, t)}
            </span>
          </>
        ) : null}
      </div>

      <div className="campaign-trust__terms">
        <h3 className="campaign-trust__terms-title">{t("terms")}</h3>
        <dl className="campaign-trust__terms-grid">
          {knownTerms.map((term) => (
            <div className="campaign-trust__term" key={term.label}>
              <dt>{term.label}</dt>
              <dd className="tabular">{term.value}</dd>
            </div>
          ))}
        </dl>
        <p className="campaign-trust__terms-note">
          {t("note")}
        </p>
        {feeNotice ? (
          <p className="campaign-trust__fee-note">{say(feeNotice)}</p>
        ) : null}
        {refundNotice ? (
          <p className="campaign-trust__refund-note">{say(refundNotice)}</p>
        ) : null}
      </div>

      {showDispute ? (
        <div className="campaign-trust__dispute" data-dispute={dispute.status}>
          <span className={`campaign-trust-badge campaign-trust-badge--${dispute.tone}`}>
            {say(dispute.label)}
          </span>
          <p className="campaign-trust__dispute-note">
            {dispute.status === "active"
              ? t("disputeActive")
              : dispute.windowClosesAt
                ? t("disputeUntil", { windowClosesAt: dispute.windowClosesAt })
                : t("disputeClosed")}
          </p>
        </div>
      ) : null}
    </section>
  );
}

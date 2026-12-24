"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Translator } from "../../i18n/translator";

/** License type enum matching RFC #310 License NFT Schema */
export type LicenseType = "personal" | "remix" | "commercial";

interface LicenseTypeSelectorProps {
  selected: LicenseType;
  onSelect: (type: LicenseType) => void;
  personalPriceUsd: number;
  remixPriceUsd: number;
  commercialPriceUsd: number;
  availability?: Partial<Record<LicenseType, {
    enabled: boolean;
    reason?: string;
  }>>;
}

export const LICENSE_OPTIONS: {
  type: LicenseType;
  labelKey: Parameters<Translator<"Marketplace">>[0];
  desc: Parameters<Translator<"Marketplace">>[0];
  includes?: Parameters<Translator<"Marketplace">>[0];
}[] = [
  {
    type: "personal",
    labelKey: "licenseType.personal.label",
    desc: "licenseType.personal.desc",
  },
  {
    type: "remix",
    labelKey: "licenseType.remix.label",
    desc: "licenseType.remix.desc",
    includes: "licenseType.remix.includes",
  },
  {
    type: "commercial",
    labelKey: "licenseType.commercial.label",
    desc: "licenseType.commercial.desc",
    includes: "licenseType.commercial.includes",
  },
];

function formatUsd(n: number, t: Translator<"Marketplace">): string {
  if (n === 0) return t("free");
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(2)}`;
}

/**
 * Radio card group for the buy flow.
 * Maps to RFC #310 §1 rights matrix: Personal ⊂ Remix ⊂ Commercial.
 * Selected value stored as licenseType for future LicenseRegistry.mintLicense() (Phase 2).
 */
export function LicenseTypeSelector({
  selected,
  onSelect,
  personalPriceUsd,
  remixPriceUsd,
  commercialPriceUsd,
  availability,
}: LicenseTypeSelectorProps) {
  const t = useTranslations("Marketplace");
  const priceMap: Record<LicenseType, number> = {
    personal: personalPriceUsd,
    remix: remixPriceUsd,
    commercial: commercialPriceUsd,
  };

  return (
    <div className="license-selector">
      <span className="license-selector__label">{t("licenseType.title")}</span>
      {LICENSE_OPTIONS.map((opt) => {
        const optionAvailability = availability?.[opt.type];
        const disabled = optionAvailability?.enabled === false;
        return (
        <label
          key={opt.type}
          className={`license-option ${selected === opt.type ? "license-option--selected" : ""}${disabled ? " license-option--disabled" : ""}`}
          title={optionAvailability?.reason}
          onClick={() => {
            if (!disabled) onSelect(opt.type);
          }}
        >
          <input
            type="radio"
            name="licenseType"
            value={opt.type}
            checked={selected === opt.type}
            disabled={disabled}
            onChange={() => {
              if (!disabled) onSelect(opt.type);
            }}
          />
          <span className="license-option__radio" />
          <div className="license-option__content">
            <div className="license-option__name">{t(opt.labelKey)}</div>
            <div className="license-option__desc">
              {disabled ? optionAvailability?.reason ?? t("licenseType.noListing") : t(opt.desc)}
            </div>
            {opt.includes && (
              <div className="license-option__includes">✓ {t(opt.includes)}</div>
            )}
          </div>
          <div className="license-option__price">
            {formatUsd(priceMap[opt.type], t)}
            <small>{t("licenseType.usd")}</small>
          </div>
        </label>
        );
      })}
    </div>
  );
}

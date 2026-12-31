"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useKnownText } from "../../i18n/CatalogProvider";

export interface PricingTemplate {
  id: string;
  name: string;
  description: string;
  pricing: {
    basePlayPriceUsd: number;
    remixSurchargeMultiplier: number;
    commercialMultiplier: number;
    floorUsd: number;
    ceilingUsd: number;
  };
}

interface PricingTemplatesProps {
  templates: PricingTemplate[];
  activeTemplateId: string | null;
  onApply: (template: PricingTemplate) => void;
}

export function PricingTemplates({ templates, activeTemplateId, onApply }: PricingTemplatesProps) {
  const say = useKnownText();
  const tStemPricing = useTranslations("StemPricing");
  return (
    <div className="pricing-templates-row">
      {templates.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`pricing-template-card ${activeTemplateId === t.id ? "active" : ""}`}
          aria-pressed={activeTemplateId === t.id}
          onClick={() => onApply(t)}
        >
          <span className="template-head">
            <span className="template-name">{say(t.name)}</span>
            <span className="template-price">
              {t.pricing.basePlayPriceUsd === 0
                ? tStemPricing("free")
                : `$${t.pricing.basePlayPriceUsd.toFixed(2)}`}
            </span>
          </span>
          <span className="template-desc">{say(t.description)}</span>
        </button>
      ))}
    </div>
  );
}

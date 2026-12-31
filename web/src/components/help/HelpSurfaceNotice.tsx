"use client";

import { useTranslations } from "next-intl";
import { useProductSurfaces } from "../../hooks/useProductSurfaces";
import type { ProductSurface } from "../../lib/productSurfaces";
import type { Translator } from "../../i18n/translator";

const SURFACE_LABELS: Record<ProductSurface, Parameters<Translator<"Help">>[0]> = {
  showsPledging: "surface.showsPledging",
  paidCollects: "surface.paidCollects",
  stemPurchases: "surface.stemPurchases",
  wallet: "surface.wallet",
  agentPayments: "surface.agentPayments",
  aiGeneration: "surface.aiGeneration",
  disputes: "surface.disputes",
  community: "surface.community",
  sceneScout: "surface.sceneScout",
  sonicRadar: "surface.sonicRadar",
  desktopApp: "surface.desktopApp",
  feedback: "surface.feedback",
  personalUploads: "surface.personalUploads",
};

/**
 * Tells the reader when a guide describes something this deployment does not
 * offer (#2658). Renders nothing until the switches load, or when all of the
 * guide's surfaces are on.
 */
export function HelpSurfaceNotice({ surfaces }: { surfaces: ProductSurface[] }) {
  const t = useTranslations("Help");
  const { surfaces: state, loaded } = useProductSurfaces();
  if (!loaded) return null;
  const off = surfaces.filter((surface) => !state[surface]);
  if (off.length === 0) return null;
  return (
    <p className="help-callout help-callout--warning" role="note">
      {t("surface.notOffered", { map: off.map((surface) => t(SURFACE_LABELS[surface])).join(", ") })}
    </p>
  );
}

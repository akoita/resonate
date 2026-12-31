"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { AdultConfirmation } from "../../components/create/AdultConfirmation";
import { SurfaceGate } from "../../components/system/SurfaceGate";

// Dynamically import the create page content with ssr: false to prevent
// Next.js from preloading create.css on unrelated pages (homepage, release, etc.)
const CreatePageContent = dynamic(() => import("./CreatePageContent"), {
  ssr: false,
});

/** Shown when the deployment switches AI generation off (#2658). */
function CreateUnavailable() {
  const t = useTranslations("Create");
  return (
    <main className="create-unavailable" role="status" style={{ padding: "48px 24px", maxWidth: 640 }}>
      <h1>{t("unavailable.title")}</h1>
      <p>
        {t("unavailable.body")}
      </p>
      <p>
        <Link href="/">{t("unavailable.home")}</Link>
      </p>
    </main>
  );
}

export default function CreatePage() {
  const t = useTranslations("Create");
  return (
    <SurfaceGate surface="aiGeneration" fallback={<CreateUnavailable />}>
      <AdultConfirmation title={t("signIn")}>
        <CreatePageContent />
      </AdultConfirmation>
    </SurfaceGate>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { CampaignDetailView } from "./CampaignDetailView";
import { CampaignEditView } from "./CampaignEditView";
import {
  canonicalCampaignRedirect,
  getCampaignForViewer,
  type Campaign,
} from "../../lib/shows";

type LookupState =
  | { kind: "checking" }
  | { kind: "found"; campaign: Campaign }
  | { kind: "missing" };

/**
 * Shown when the server could not find a campaign. The server reads without a
 * session, so a campaign of a restricted artist (#2836) is missing there even
 * for viewers allowed to see it. Read it again with the viewer's session; a
 * signed-out viewer, or one without access, gets the not-found message.
 */
export function CampaignViewerLookup({
  requestedId,
  view,
}: {
  requestedId: string;
  view: "detail" | "edit";
}) {
  const t = useTranslations("ShowDetail");
  const { token, sessionChecked } = useAuth();
  const router = useRouter();
  // The answer for this campaign and session; anything else is still loading.
  const [result, setResult] = useState<{ key: string; campaign: Campaign | null } | null>(null);
  const key = `${requestedId}\n${token ?? ""}`;

  useEffect(() => {
    if (!sessionChecked || !token) return;
    let cancelled = false;
    const lookupKey = `${requestedId}\n${token}`;
    void getCampaignForViewer(requestedId).then((campaign) => {
      if (!cancelled) setResult({ key: lookupKey, campaign });
    });
    return () => {
      cancelled = true;
    };
  }, [requestedId, sessionChecked, token]);

  let state: LookupState = { kind: "checking" };
  if (sessionChecked && !token) state = { kind: "missing" };
  else if (result?.key === key) {
    state = result.campaign ? { kind: "found", campaign: result.campaign } : { kind: "missing" };
  }

  const redirectTo =
    state.kind === "found"
      ? canonicalCampaignRedirect(requestedId, state.campaign, view === "edit" ? "/edit" : "")
      : null;

  useEffect(() => {
    if (redirectTo) router.replace(redirectTo);
  }, [redirectTo, router]);

  if (state.kind === "found" && !redirectTo) {
    return view === "edit" ? (
      <CampaignEditView campaign={state.campaign} />
    ) : (
      <CampaignDetailView campaign={state.campaign} requestedId={requestedId} />
    );
  }

  return (
    <main className="shows-surface shows-page">
      <div className="shows-page__empty" role="status" aria-busy={state.kind === "checking"}>
        {state.kind === "missing" ? (
          <>
            <strong>{t("unavailable")}</strong>
            <p>{t("unavailableBody")}</p>
            <Link href="/shows" className="shows-page__create-link">
              {t("seeAll")}
            </Link>
          </>
        ) : (
          <p>{t("loading")}</p>
        )}
      </div>
    </main>
  );
}

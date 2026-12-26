"use client";

import { useTranslations } from "next-intl";
import { AskArtistButton } from "./AskArtistButton";

/**
 * Business use of a song (adverts, films, brands) has no fixed price (#3133):
 * the row says so and, when the song is known, opens the request form.
 */
export function BusinessUseByRequest({
  trackId,
  trackTitle,
  className = "",
}: {
  trackId?: string | null;
  trackTitle?: string | null;
  className?: string;
}) {
  const t = useTranslations("LicenseRequests");
  return (
    <div
      className={`business-by-request flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-zinc-700 px-4 py-3 ${className}`}
    >
      <div className="min-w-0 flex-1 basis-56">
        <div className="text-sm text-zinc-200">{t("byRequest.title")}</div>
        <div className="text-xs text-zinc-400">{t("byRequest.body")}</div>
      </div>
      {trackId ? (
        <AskArtistButton trackId={trackId} trackTitle={trackTitle} kind="business_use" className="ui-btn ui-btn-ghost shrink-0">
          {t("byRequest.ask")}
        </AskArtistButton>
      ) : null}
    </div>
  );
}

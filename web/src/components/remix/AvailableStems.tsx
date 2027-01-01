"use client";

import { describeAvailableStemAction, SAVING_LATEST_CHANGES_REASON } from "./remixStudioStatus";
import { stemDisplayName } from "./remixStudioEdits";
import Link from "next/link";
import type { RemixProject, RemixProjectAvailableStem, RemixProjectSource } from "../../lib/api";
import { useTranslations } from "next-intl";
import type { SayKnown } from "../../i18n/knownText";

/** The track's other stems, which can join the session or need a license. */
export function AvailableStems({
  secondarySource,
  availableStems,
  project,
  published,
  saving,
  dirty,
  addingStemId,
  say,
  handleAddStem,
}: {
  secondarySource: RemixProjectSource | null;
  availableStems: RemixProjectAvailableStem[];
  project: RemixProject;
  published: boolean;
  saving: boolean;
  dirty: boolean;
  addingStemId: string | null;
  say: SayKnown;
  handleAddStem: (stemId: string) => Promise<void>;
}) {
  const t = useTranslations("Remix");

  return (
    <div className="mt-5 border-t border-zinc-800 pt-4">
      <h3 className="text-sm font-semibold text-zinc-200 mb-1">
        {secondarySource ? t("editor.alsoTracks") : t("editor.alsoTrack")}
      </h3>
      <p className="text-zinc-500 text-xs mb-3">
        {t("editor.licensedJoin")}
      </p>
      <ul className="space-y-2">
        {availableStems.map((stem) => {
          const action = describeAvailableStemAction(stem);
          return (
            <li
              key={stem.stemId}
              className="border border-zinc-800 rounded-md px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-2"
            >
              <div className="min-w-[8rem] flex-1">
                <div className="text-sm text-zinc-300">
                  {stemDisplayName(stem)}
                </div>
                <div className="text-xs text-zinc-500">
                  {stem.type}
                  {secondarySource && stem.sourceTrackId === secondarySource.trackId
                    ? t("editor.trackB", { trackTitle: secondarySource.trackTitle })
                    : secondarySource
                      ? t("editor.trackA", { trackTitle: project.source.trackTitle })
                      : ""}
                </div>
              </div>
              {action.kind === "add" ? (
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost remix-add-stem-btn"
                  disabled={
                    published ||
                    saving ||
                    dirty ||
                    addingStemId !== null
                  }
                  title={
                    dirty || saving
                      ? say(SAVING_LATEST_CHANGES_REASON)
                      : t("editor.addStemTitle", { stemDisplayName: stemDisplayName(stem) })
                  }
                  onClick={() => void handleAddStem(stem.stemId)}
                >
                  {addingStemId === stem.stemId
                    ? t("editor.adding")
                    : say(action.label)}
                </button>
              ) : action.kind === "license" && action.href ? (
                <Link
                  href={action.href}
                  className="ui-btn ui-btn-ghost remix-license-stem-link"
                >
                  {say(action.label)}
                </Link>
              ) : (
                <span
                  className="text-xs text-zinc-500"
                  aria-disabled="true"
                >
                  {say(action.label)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

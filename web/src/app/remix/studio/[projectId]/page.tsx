"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../../../../components/auth/AuthProvider";
import { classifyProjectLoadError } from "../../../../components/remix/remixStudioStatus";
import { RemixStudioEditor } from "../../../../components/remix/RemixStudioEditor";
import { getRemixProject, type RemixProject } from "../../../../lib/api";
import { useRecordRecentView } from "../../../../components/home/RecordRecentView";

type LoadState =
  | { kind: "loading" }
  | { kind: "forbidden" }
  | { kind: "missing" }
  | { kind: "error" }
  | { kind: "loaded"; project: RemixProject };

/**
 * Remix Studio page shell (#894/#895): auth gate, project loading, and
 * friendly 403/404 states around the RemixStudioEditor.
 */
export default function RemixStudioPage() {
  const t = useTranslations("Remix");
  const params = useParams();
  const projectId = params.projectId as string;
  const { token, login } = useAuth();
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    // The signed-out state is derived at render time from the auth token.
    if (!projectId || !token) return;
    let cancelled = false;
    getRemixProject(token, projectId)
      .then((project) => {
        if (!cancelled) setState({ kind: "loaded", project });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "";
        setState({ kind: classifyProjectLoadError(message) });
      });
    return () => {
      cancelled = true;
    };
  }, [token, projectId]);

  // #2735: an unpublished draft is remembered on this device for Home's
  // "Jump back in". A published remix appears there as its release instead.
  const project = state.kind === "loaded" ? state.project : null;
  useRecordRecentView(
    project && !project.publishedReleaseId
      ? {
        kind: "remixDraft",
        id: project.id,
        title: project.title,
        subtitle: t("page.remixOf", { trackTitle: project.source.trackTitle }),
        href: `/remix/studio/${encodeURIComponent(project.id)}`,
      }
      : null,
  );

  if (!token) {
    return (
      <div className="min-h-screen bg-ds-surface flex items-center justify-center">
        <div className="text-center max-w-md px-4">
          <h1 className="text-2xl font-bold text-white mb-2">
            {t("page.signInTitle")}
          </h1>
          <p className="text-zinc-400 mb-4">
            {t("page.private")}
          </p>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            onClick={() => void login?.()}
          >
            {t("page.signIn")}
          </button>
        </div>
      </div>
    );
  }

  if (state.kind === "loading") {
    return (
      <div className="min-h-screen bg-ds-surface flex items-center justify-center">
        <div className="animate-pulse space-y-4 text-center" aria-busy="true">
          <div className="w-16 h-16 rounded-full bg-zinc-800 mx-auto" />
          <div className="h-4 bg-zinc-800 rounded w-40 mx-auto" />
        </div>
      </div>
    );
  }

  if (state.kind !== "loaded") {
    const copy =
      state.kind === "forbidden"
        ? {
            title: t("page.privateTitle"),
            body: t("page.privateBody"),
          }
        : state.kind === "missing"
          ? {
              title: t("page.notFound"),
              body: t("page.notFoundBody"),
            }
          : {
              title: t("page.loadFailed"),
              body: t("page.loadFailedBody"),
            };
    return (
      <div className="min-h-screen bg-ds-surface flex items-center justify-center">
        <div className="text-center max-w-md px-4">
          <h1 className="text-2xl font-bold text-white mb-2">{copy.title}</h1>
          <p className="text-zinc-400 mb-4">{copy.body}</p>
          <Link href="/" className="text-emerald-500 hover:text-emerald-400">
            {t("page.home")}
          </Link>
        </div>
      </div>
    );
  }

  return <RemixStudioEditor project={state.project} />;
}

"use client";

import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { fetchDropsBrowse, type DropsBrowseResponse } from "../../lib/api";
import {
  DropsBrowseView,
  dropsBrowseHref,
  dropsBrowseRequest,
  type DropsBrowseQuery,
} from "./DropsBrowseView";

/**
 * The /drops gallery. The server renders the open catalog (it has no session),
 * so drops of restricted artists (#2836) are missing from that render. Once a
 * viewer is signed in, the gallery is read again with their session, so it
 * shows the same drops as Home's Drops shelf, which is read in the browser.
 */
export function DropsBrowseExplorer({
  initialResult,
  initialFailed = false,
  query,
}: {
  initialResult?: DropsBrowseResponse;
  initialFailed?: boolean;
  query: DropsBrowseQuery;
}) {
  const { token } = useAuth();
  // The gallery read with this session and query; ignored once either changes.
  const viewerKey = token ? `${token}\n${dropsBrowseHref(query)}` : null;
  const [viewerRead, setViewerRead] = useState<{
    key: string;
    result: DropsBrowseResponse;
  } | null>(null);

  useEffect(() => {
    if (!viewerKey) return;
    let cancelled = false;
    fetchDropsBrowse(dropsBrowseRequest(query))
      .then((result) => {
        if (!cancelled) setViewerRead({ key: viewerKey, result });
      })
      // Keep the server render when the re-read fails.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // `viewerKey` already covers every field of `query`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerKey]);

  if (viewerKey && viewerRead?.key === viewerKey) {
    return <DropsBrowseView result={viewerRead.result} query={query} />;
  }
  return (
    <DropsBrowseView result={initialResult} query={query} failed={initialFailed} />
  );
}

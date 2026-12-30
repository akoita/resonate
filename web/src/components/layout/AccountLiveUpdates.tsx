"use client";

import { useEffect } from "react";
import { useAuth } from "../auth/AuthProvider";
import { API_BASE } from "../../lib/api";
import { announceAccountChangedElsewhere, type AccountArea } from "../../lib/accountChanges";
import { startAccountLiveUpdates } from "../../lib/accountLiveUpdates";
import { forgetCatalogSwaps } from "../../lib/catalogSwaps";
import { notifyLibraryTracksChanged } from "../../lib/libraryTracksEvents";
import { refreshPersonalUploads } from "../../lib/personalUploads";
import { notifySavedPlaylistsChanged } from "../../lib/savedPlaylistsEvents";

/** Reads one area again, through the announcements each surface already listens to. */
export function refreshAccountArea(area: AccountArea): void {
    if (area === "library") {
        // Where each online copy stands, then the rows themselves.
        void refreshPersonalUploads();
        // A file may have been swapped for its artist's release, or taken back.
        forgetCatalogSwaps();
        notifyLibraryTracksChanged();
    } else {
        notifySavedPlaylistsChanged();
    }
    announceAccountChangedElsewhere(area);
}

/**
 * In the shell of every page: what this person changes on another device shows
 * up here by itself. The desktop app has no reload key, and nobody should need
 * one in a browser either.
 */
export function AccountLiveUpdates() {
    const { token } = useAuth();
    useEffect(() => {
        if (!token) return;
        return startAccountLiveUpdates({ baseUrl: API_BASE, token, refresh: refreshAccountArea });
    }, [token]);
    return null;
}

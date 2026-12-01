"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pagePart } from "../lib/agentPage";
import { useAuth } from "../components/auth/AuthProvider";
import { getDiscoveryJournal, type DiscoveryJournal } from "../lib/api";

/** `fromPage`: the first load joins the AI DJ page's one request (#2752). */
export function useDiscoveryJournal(options: { fromPage?: boolean } = {}) {
    const { status, token } = useAuth();
    const firstLoadRef = useRef(true);
    const fromPage = options.fromPage === true;
    const [journal, setJournal] = useState<DiscoveryJournal | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchJournal = useCallback(async () => {
        if (status !== "authenticated" || !token) return;
        const viaPage = fromPage && firstLoadRef.current;
        firstLoadRef.current = false;
        setIsLoading(true);
        setError(null);
        try {
            const next = viaPage
                ? await pagePart(token, "discoveries", () => getDiscoveryJournal(token))
                : await getDiscoveryJournal(token);
            if (next) setJournal(next);
        } catch {
            // Keep any journal already shown; surface a quiet retry message.
            setError("We could not load your discoveries. Try again in a moment.");
        } finally {
            setIsLoading(false);
        }
    }, [status, token, fromPage]);

    useEffect(() => {
        fetchJournal();
    }, [fetchJournal]);

    return { journal, isLoading, error, refetch: fetchJournal };
}

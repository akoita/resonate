"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { pagePart } from "../lib/agentPage";
import { useAuth } from "../components/auth/AuthProvider";
import { getAgentHistory, getAgentHistorySummary, type AgentHistorySummary, type AgentSession } from "../lib/api";

/** `fromPage`: the first load joins the AI DJ page's one request (#2752). */
export function useAgentHistory(options: { fromPage?: boolean } = {}) {
    const { status, token } = useAuth();
    const firstLoadRef = useRef(true);
    const fromPage = options.fromPage === true;
    const [sessions, setSessions] = useState<AgentSession[]>([]);
    const [summary, setSummary] = useState<AgentHistorySummary | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    const fetchHistory = useCallback(async () => {
        if (status !== "authenticated" || !token) return;
        const viaPage = fromPage && firstLoadRef.current;
        firstLoadRef.current = false;
        setIsLoading(true);
        try {
            // History is non-critical: a failed request keeps its previous value.
            const [result, totals] = await Promise.allSettled([
                viaPage ? pagePart(token, "history", () => getAgentHistory(token)) : getAgentHistory(token),
                viaPage
                    ? pagePart(token, "historySummary", () => getAgentHistorySummary(token))
                    : getAgentHistorySummary(token),
            ]);
            if (result.status === "fulfilled" && result.value) setSessions(result.value);
            if (totals.status === "fulfilled" && totals.value) setSummary(totals.value);
        } finally {
            setIsLoading(false);
        }
    }, [status, token, fromPage]);

    useEffect(() => {
        fetchHistory();
    }, [fetchHistory]);

    return { sessions, summary, isLoading, refetch: fetchHistory };
}

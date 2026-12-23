"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { pagePart } from "../lib/agentPage";
import { useAuth } from "../components/auth/AuthProvider";
import {
    getAgentConfig,
    createAgentConfig,
    updateAgentConfig,
    mintAgentIdentity,
    attestAgentReputation,
    startAgentSession,
    stopAgentSession,
    type AgentConfig,
    type AgentNextPreferences,
} from "../lib/api";

/** `fromPage`: the first load joins the AI DJ page's one request (#2752). */
export function useAgentConfig(options: { fromPage?: boolean } = {}) {
    const { status, token } = useAuth();
    const firstLoadRef = useRef(true);
    const fromPage = options.fromPage === true;
    const [config, setConfig] = useState<AgentConfig | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [showWizard, setShowWizard] = useState(false);
    // The last read failed: a null config then means "unknown", not "no DJ yet".
    const [loadFailed, setLoadFailed] = useState(false);

    const fetchConfig = useCallback(async () => {
        if (status !== "authenticated" || !token) return;
        const viaPage = fromPage && firstLoadRef.current;
        firstLoadRef.current = false;
        setIsLoading(true);
        try {
            const result = viaPage
                ? await pagePart(token, "config", () => getAgentConfig(token))
                : await getAgentConfig(token);
            setConfig(result);
            setShowWizard(!result);
            setLoadFailed(false);
        } catch {
            setLoadFailed(true);
            setShowWizard(true);
        } finally {
            setIsLoading(false);
        }
    }, [status, token, fromPage]);

    useEffect(() => {
        fetchConfig();
    }, [fetchConfig]);

    const createConfig = useCallback(
        async (input: { name: string; vibes: string[]; monthlyCapUsd: number }) => {
            if (!token) return;
            const result = await createAgentConfig(token, input);
            setConfig(result);
            setShowWizard(false);
            return result;
        },
        [token]
    );

    const patchConfig = useCallback(
        async (input: { name?: string; vibes?: string[]; stemTypes?: string[]; sessionMode?: "curate" | "buy"; monthlyCapUsd?: number; isActive?: boolean; allowExplicit?: boolean }) => {
            if (!token) return;
            const result = await updateAgentConfig(token, input);
            setConfig(result);
            return result;
        },
        [token]
    );

    const startSession = useCallback(async (input?: { preferences?: AgentNextPreferences }) => {
        if (!config || !token) return;
        const result = await startAgentSession(token, input);
        if (result.status === "started") {
            setConfig((prev) => prev ? { ...prev, isActive: true } : prev);
        }
        return result;
    }, [config, token]);

    const mintIdentity = useCallback(async () => {
        if (!token) return;
        const result = await mintAgentIdentity(token);
        setConfig(result);
        return result;
    }, [token]);

    const attestReputation = useCallback(async () => {
        if (!token) return;
        const result = await attestAgentReputation(token);
        setConfig(result);
        return result;
    }, [token]);

    const stopSession = useCallback(async () => {
        if (!config || !token) return;
        const result = await stopAgentSession(token);
        if (result.status === "stopped") {
            setConfig((prev) => prev ? { ...prev, isActive: false } : prev);
        }
        return result;
    }, [config, token]);

    return {
        config,
        isLoading,
        loadFailed,
        showWizard,
        setShowWizard,
        createConfig,
        updateConfig: patchConfig,
        mintIdentity,
        attestReputation,
        startSession,
        stopSession,
        refetch: fetchConfig,
    };
}

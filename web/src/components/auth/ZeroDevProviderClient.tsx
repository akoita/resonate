"use client";

import React, { createContext, useContext, useMemo } from "react";
import { getZeroDevProjectId } from "../../lib/passkeyConfig";
import { WALLET_CHAIN_ID } from "../../lib/walletChain";

type ZeroDevState = {
    projectId: string | null;
    chainId: number;
};

const ZeroDevContext = createContext<ZeroDevState | null>(null);

/** Every page loads this, so it must not import the wallet library (see lib/publicClient.ts). */
export default function ZeroDevProviderClient({
    children,
    projectId,
}: {
    children: React.ReactNode;
    projectId?: string;
}) {
    const finalProjectId = getZeroDevProjectId(projectId);
    const value = useMemo(
        () => ({ projectId: finalProjectId, chainId: WALLET_CHAIN_ID }),
        [finalProjectId]
    );

    return <ZeroDevContext.Provider value={value}>{children}</ZeroDevContext.Provider>;
}

export function useZeroDev() {
    const context = useContext(ZeroDevContext);
    if (!context) {
        throw new Error("useZeroDev must be used within a ZeroDevProviderClient");
    }
    return context;
}

"use client";

import { useState, useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import { EMAIL_SESSION_EXPIRED_MESSAGE, restoreHostedKernelAccount, signedInWithEmail } from "../../lib/hostedKernelAccount";
import {
    enableSmartAccount,
    refreshSmartAccount,
} from "../../lib/api";
import { WalletRecord } from "../../lib/api";
import { getKernelAccountConfig } from "../../lib/accountAbstraction";
import { normalizeContractWriteError } from "../../lib/contractErrors";
import { getExplorerAddressUrl, getExplorerTxUrl } from "../../lib/explorer";
import { useWalletClient } from "../../hooks/useWalletClient";
import { useFundingOptions, usePaymentAssetBalances, usePaymentAssets } from "../../hooks/usePaymentAssets";
import { FundingActions } from "../payments/FundingActions";
import {
    formatPaymentAmountWithSymbol,
    ZERO_PAYMENT_TOKEN,
} from "../../lib/payments";

type Props = {
    wallet: WalletRecord | null;
    address: string | null;
    isDeployed: boolean;
    recheck: () => void;
};

function AddressValue({ value, href, badge }: {
    value: string | null | undefined;
    href?: string;
    badge?: string;
}) {
    const t = useTranslations("Wallet");
    const [expanded, setExpanded] = useState(false);
    const [copied, setCopied] = useState(false);

    if (!value) return <span className="vault-detail-value">—</span>;

    const isHex = value.startsWith("0x");
    const short = isHex ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;

    const copy = async (e: React.MouseEvent) => {
        e.stopPropagation();
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <span className="vault-detail-value">
            {isHex ? (
                <span className="vault-addr-container">
                    <button
                        className="vault-addr-toggle"
                        onClick={() => setExpanded(!expanded)}
                        title={expanded ? t("address.collapse") : t("address.showFull")}
                    >
                        <span className={expanded ? "vault-addr-full" : "vault-addr-short"}>
                            {expanded ? value : short}
                        </span>
                    </button>

                    <button className="vault-addr-action" onClick={copy} title={t("address.copy")}>
                        {copied ? (
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#2ec486" strokeWidth="2.5">
                                <polyline points="20 6 9 17 4 12" />
                            </svg>
                        ) : (
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
                            </svg>
                        )}
                    </button>

                    {href && (
                        <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="vault-addr-action"
                            title={t("address.explorer")}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
                                <polyline points="15 3 21 3 21 9" />
                                <line x1="10" y1="14" x2="21" y2="3" />
                            </svg>
                        </a>
                    )}
                </span>
            ) : (
                value
            )}
            {badge && <span className="vault-detail-badge">{badge}</span>}
        </span>
    );
}

export default function VaultSmartAccountCard({ wallet, address, isDeployed, recheck }: Props) {
    const t = useTranslations("Wallet");
    const { token, refreshWallet, webAuthnKey, kernelAccount } = useAuth();
    const { publicClient, chainId } = useWalletClient();
    const { assets: paymentAssets, loading: paymentAssetsLoading } = usePaymentAssets(chainId);
    const { options: fundingOptions } = useFundingOptions({ chainId, wallet: address });
    const [status, setStatus] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
    const supportedStableAssets = useMemo(() => {
        return paymentAssets.filter((asset) => (
            asset.enabled &&
            asset.kind === "stablecoin" &&
            (!chainId || asset.chainId === chainId) &&
            asset.tokenAddress.toLowerCase() !== ZERO_PAYMENT_TOKEN
        ));
    }, [chainId, paymentAssets]);
    const {
        balances: stableBalances,
        loading: stableBalancesLoading,
        error: stableBalancesError,
    } = usePaymentAssetBalances({
        wallet: address,
        assets: supportedStableAssets,
        refreshKey: balanceRefreshKey,
    });

    const run = async (action: () => Promise<void>) => {
        if (!address || !token) {
            setStatus(t("smart.signIn"));
            return;
        }
        try {
            setPending(true);
            setStatus(null);
            await action();
            await refreshWallet();
            recheck(); // re-check on-chain deployment status
            setStatus(t("smart.updated"));
        } catch (err) {
            setStatus(normalizeContractWriteError(err).message);
        } finally {
            setPending(false);
        }
    };

    /**
     * Deploy the smart account by sending a 0-value self-send UserOp.
     * Uses the webAuthnKey stored during signup/login — no re-authentication needed.
     * The SDK auto-includes initCode on the first UserOp — same as production.
     */
    const deployFromFrontend = useCallback(async () => {
        if (!address || !publicClient) {
            throw new Error("No account or public client available. Please sign in first.");
        }

        // #2876: an email sign-in has no passkey; its account comes from the email session.
        const emailAccount = signedInWithEmail()
            ? kernelAccount ?? (await restoreHostedKernelAccount(publicClient, chainId))
            : null;
        if (signedInWithEmail() && !emailAccount) {
            throw new Error(EMAIL_SESSION_EXPIRED_MESSAGE);
        }

        if (!emailAccount && !webAuthnKey) {
            throw new Error(
                "No Passkey key available. This happens after a page refresh. " +
                "Please sign out and sign back in, then try Deploy again."
            );
        }

        // Check if already deployed
        const code = await publicClient.getCode({ address: address as `0x${string}` });
        if (code && code !== "0x") {
            return; // Already deployed
        }

        // Build the Kernel account from the STORED webAuthnKey (same key used at signup)
        const { toPasskeyValidator, PasskeyValidatorContractVersion } = await import("@zerodev/passkey-validator");
        const { createKernelAccount, createKernelAccountClient } = await import("@zerodev/sdk");
        const { http, parseGwei } = await import("viem");
        const { sepolia } = await import("viem/chains");
        const deployChainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || 11155111);
        const accountConfig = getKernelAccountConfig(deployChainId);
        const { entryPoint, kernelVersion } = accountConfig;

        const bundlerUrl = process.env.NEXT_PUBLIC_BUNDLER_URL || "/api/bundler";

        // Build the Passkey validator from the stored webAuthnKey
        const account = emailAccount ?? await createKernelAccount(publicClient, {
            plugins: {
                sudo: await toPasskeyValidator(publicClient, {
                    webAuthnKey,
                    kernelVersion,
                    validatorContractVersion: PasskeyValidatorContractVersion.V0_0_1_UNPATCHED,
                    entryPoint,
                }),
            },
            ...accountConfig,
        });

        // Validate: the rebuilt account must match the UI's expected address
        const rebuiltAddress = account.address.toLowerCase();
        const expectedAddress = address.toLowerCase();
        if (rebuiltAddress !== expectedAddress) {
            console.warn(`[Deploy] Address mismatch! Rebuilt: ${account.address}, Expected: ${address}`);
            throw new Error(
                `Account address mismatch (${account.address.slice(0, 10)}… vs ${address.slice(0, 10)}…). ` +
                `Please sign out and register again.`
            );
        }

        // Create a Kernel client with local-compatible gas estimation
        const kernelClient = createKernelAccountClient({
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            account: account as any,
            chain: sepolia,
            bundlerTransport: http(bundlerUrl),
            // Override gas estimation to avoid ZeroDev-specific RPC calls
            userOperation: {
                estimateFeesPerGas: async () => ({
                    maxFeePerGas: parseGwei("2"),
                    maxPriorityFeePerGas: parseGwei("1"),
                }),
            },
        });

        // Send 0-value self-send to trigger deployment via initCode
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const txHash = await (kernelClient as any).sendTransaction({
            to: account.address as `0x${string}`,
            data: "0x" as `0x${string}`,
            value: BigInt(0),
        });

        console.log(`[Deploy] Smart account deployed at ${account.address}, tx: ${txHash}`);
    }, [address, publicClient, webAuthnKey, kernelAccount, chainId]);

    return (
        <div className="vault-card">
            <div className="vault-card-header">
                <span className="vault-card-title">
                    <svg className="vault-card-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M12 2L2 7l10 5 10-5-10-5z" />
                        <path d="M2 17l10 5 10-5" />
                        <path d="M2 12l10 5 10-5" />
                    </svg>
                    {t("account.smartAccount")}
                </span>
                <span className={`vault-status-badge ${isDeployed ? "vault-status-badge--active" : "vault-status-badge--inactive"}`}>
                    <span className="vault-status-dot" />
                    {isDeployed ? t("smart.deployed") : t("security.pending")}
                </span>
            </div>

            {/* Account Details */}
            <div className="vault-detail-list">
                <div className="vault-detail-row">
                    <span className="vault-detail-label">{t("smart.address")}</span>
                    <AddressValue value={address} href={getExplorerAddressUrl(address)} />
                </div>
                <div className="vault-detail-row">
                    <span className="vault-detail-label">{t("account.entryPoint")}</span>
                    <AddressValue value={wallet?.entryPoint} href={getExplorerAddressUrl(wallet?.entryPoint)} />
                </div>
                <div className="vault-detail-row">
                    <span className="vault-detail-label">{t("account.factory")}</span>
                    <AddressValue value={wallet?.factory} href={getExplorerAddressUrl(wallet?.factory)} />
                </div>
                <div className="vault-detail-row">
                    <span className="vault-detail-label">{t("account.paymaster")}</span>
                    <span className="vault-detail-value">
                        {wallet?.paymaster ? (
                            <a href="https://dashboard.pimlico.io" target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                {t("account.pimlico")}
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ opacity: 0.5 }}>
                                    <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
                                    <polyline points="15 3 21 3 21 9" />
                                    <line x1="10" y1="14" x2="21" y2="3" />
                                </svg>
                            </a>
                        ) : t("account.selfFunded")}
                        {wallet?.paymaster && <span className="vault-detail-badge">✓</span>}
                    </span>
                </div>
                <div className="vault-detail-row">
                    <span className="vault-detail-label">{t("account.bundler")}</span>
                    <span className="vault-detail-value">
                        {wallet?.bundler?.includes("pimlico") ? (
                            <a href="https://dashboard.pimlico.io" target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                                {t("account.pimlico")}
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ opacity: 0.5 }}>
                                    <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
                                    <polyline points="15 3 21 3 21 9" />
                                    <line x1="10" y1="14" x2="21" y2="3" />
                                </svg>
                            </a>
                        ) : (
                            <AddressValue value={wallet?.bundler} />
                        )}
                    </span>
                </div>
                {wallet?.deploymentTxHash && (
                    <div className="vault-detail-row">
                        <span className="vault-detail-label">{t("smart.deployTx")}</span>
                        <AddressValue
                            value={wallet.deploymentTxHash}
                            href={getExplorerTxUrl(wallet.deploymentTxHash)}
                        />
                    </div>
                )}
            </div>

            {/* Actions */}
            <div className="vault-actions">
                <button
                    className="vault-btn vault-btn--ghost vault-btn--sm"
                    disabled={pending}
                    onClick={() => run(async () => {
                        await refreshSmartAccount(token!);
                        setBalanceRefreshKey((key) => key + 1);
                    })}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polyline points="23 4 23 10 17 10" />
                        <path d="M20.49 15a9 9 0 11-2.12-9.36L23 10" />
                    </svg>
                    {t("hero.refresh")}
                </button>
                {!isDeployed && (
                    <>
                        <button
                            className="vault-btn vault-btn--ghost vault-btn--sm"
                            disabled={pending}
                            onClick={() => run(async () => { await enableSmartAccount(token!); })}
                        >
                            {t("smart.enable")}
                        </button>
                        <button
                            className="vault-btn vault-btn--primary vault-btn--sm"
                            disabled={pending}
                            onClick={() => run(async () => { await deployFromFrontend(); })}
                        >
                            {t("smart.deploy")}
                        </button>
                    </>
                )}
            </div>

            <div className="vault-asset-balances">
                <div className="vault-asset-balances__header">
                    <span className="vault-asset-balances__title">{t("smart.stablecoins")}</span>
                    <span className="vault-asset-balances__hint">{t("smart.settlement")}</span>
                </div>
                {paymentAssetsLoading || stableBalancesLoading ? (
                    <div className="vault-asset-balances__status">{t("smart.loadingBalances")}</div>
                ) : stableBalancesError ? (
                    <div className="vault-asset-balances__status vault-asset-balances__status--warning">
                        {t("smart.balancesFailed")}
                    </div>
                ) : supportedStableAssets.length === 0 ? (
                    <div className="vault-asset-balances__status">{t("smart.noStablecoins")}</div>
                ) : (
                    <div className="vault-asset-balances__list">
                        {supportedStableAssets.map((asset) => {
                            const balance = stableBalances.find((entry) => entry.asset.assetId === asset.assetId);
                            return (
                                <div key={`${asset.chainId}:${asset.assetId}`} className="vault-asset-balance-row">
                                    <div className="vault-asset-balance-row__asset">
                                        <span className="vault-asset-balance-row__symbol">{asset.symbol}</span>
                                        <span className="vault-asset-balance-row__name">{asset.name}</span>
                                    </div>
                                    <div className="vault-asset-balance-row__amount">
                                        {balance
                                            ? formatPaymentAmountWithSymbol(balance.balanceUnits, asset.decimals, asset.symbol)
                                            : `0 ${asset.symbol}`}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            <FundingActions
                options={fundingOptions}
                wallet={address}
                token={token}
                disabled={pending}
                onFunded={() => {
                    refreshWallet();
                    recheck();
                    setBalanceRefreshKey((key) => key + 1);
                }}
            />

            {/* Status Message */}
            {status && (
                <div className={`vault-alert ${status.startsWith("✓") ? "vault-alert--success" : "vault-alert--warning"}`} style={{ marginTop: "var(--space-3)" }}>
                    {status}
                </div>
            )}
        </div>
    );
}

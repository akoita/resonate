"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "../ui/Button";
import { useListStem } from "../../hooks/useContracts";
import { usePaymentAssets } from "../../hooks/usePaymentAssets";
import { useToast } from "../ui/Toast";
import { useZeroDev } from "../auth/ZeroDevProviderClient";
import {
    formatListingPrice,
    listingAssetSymbol,
    listingPaymentToken,
    parseListingPriceUnits,
    selectDefaultMarketplaceListingAsset,
} from "../../lib/listingPricing";

interface ResaleModalProps {
    modal: {
        isOpen: boolean;
        stemId: string;
        tokenId: string;
        stemTitle: string;
        onSuccess?: () => void;
    } | null;
    onClose: () => void;
}

export function ResaleModal({ modal, onClose }: ResaleModalProps) {
    // SSR guard
    if (typeof window === "undefined" || !modal?.isOpen) {
        return null;
    }

    // Key forces fresh state each time modal opens
    return <ResaleModalInner modal={modal} onClose={onClose} />;
}

function ResaleModalInner({ modal, onClose }: ResaleModalProps) {
    const t = useTranslations("Listing");
    const [price, setPrice] = useState("");
    const [duration, setDuration] = useState("7"); // days
    const { list, pending, error } = useListStem();
    const { addToast } = useToast();
    const { chainId } = useZeroDev();
    const { assets: paymentAssets, defaultAsset, loading: paymentAssetsLoading } = usePaymentAssets(chainId);

    const { stemTitle, tokenId, onSuccess } = modal!;
    const listingAsset = selectDefaultMarketplaceListingAsset({
        assets: paymentAssets,
        chainId,
        defaultAssetId: defaultAsset,
    });
    const listingSymbol = listingAssetSymbol(listingAsset);
    const listingToken = listingPaymentToken(listingAsset);

    const handleList = async () => {
        if (!price || parseFloat(price) <= 0) {
            addToast({ type: "error", title: t("resale.invalidPrice"), message: t("resale.enterValid") });
            return;
        }
        if (paymentAssetsLoading) {
            addToast({ type: "info", title: t("resale.loadingAssetTitle"), message: t("resale.loadingAssetBody") });
            return;
        }

        try {
            const priceUnits = parseListingPriceUnits({ price, asset: listingAsset });
            const durationSeconds = BigInt(parseInt(duration) * 24 * 60 * 60);
            const priceLabel = formatListingPrice({ priceUnits, asset: listingAsset });

            await list({
                tokenId: BigInt(tokenId),
                amount: BigInt(1),
                pricePerUnit: priceUnits,
                paymentToken: listingToken,
                durationSeconds,
            });

            addToast({
                type: "success",
                title: t("resale.listed"),
                message: t("resale.listedBody", { stemTitle, priceLabel }),
            });

            onSuccess?.();
            onClose();
        } catch (err) {
            console.error("Resale listing failed:", err);
            addToast({
                type: "error",
                title: t("resale.failed"),
                message: err instanceof Error ? err.message : t("resale.failedBody"),
            });
        }
    };

    const modalContent = (
        <div
            className="playlist-modal-overlay"
            onClick={onClose}
            style={{
                zIndex: 10000,
                background: "rgba(0, 0, 0, 0.85)",
                backdropFilter: "blur(12px)",
                position: "fixed",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                pointerEvents: "auto"
            }}
        >
            <div
                className="playlist-modal redesigned"
                onClick={(e) => e.stopPropagation()}
                style={{
                    boxShadow: "0 40px 100px rgba(0, 0, 0, 0.8)",
                    background: "#1D1D1D",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    borderRadius: "28px",
                    padding: "32px",
                    width: "100%",
                    maxWidth: "440px",
                    position: "relative"
                }}
            >
                <div style={{ marginBottom: 28 }}>
                    <h2 style={{ color: "white", fontSize: 26, fontWeight: 800, marginBottom: 8, letterSpacing: "-0.02em" }}>
                        {t("resale.title")}
                    </h2>
                    <p style={{ color: "#a1a1aa", fontSize: 15, lineHeight: 1.5 }}>
                        {t("resale.lead")}{" "}<span style={{ color: "white", fontWeight: 600 }}>{stemTitle}</span>
                    </p>
                </div>

                {/* Price Input */}
                <div style={{ marginBottom: 24 }}>
                    <label style={{ display: "block", color: "white", fontSize: 13, fontWeight: 700, marginBottom: 10, opacity: 0.8, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        {t("resale.price", { listingSymbol })}
                    </label>
                    <div style={{ position: "relative" }}>
                        <input
                            type="number"
                            step="0.001"
                            min="0"
                            value={price}
                            onChange={(e) => setPrice(e.target.value)}
                            placeholder="0.05"
                            autoFocus
                            className="playlist-modal-input"
                            style={{
                                width: "100%",
                                padding: "16px",
                                background: "rgba(255, 255, 255, 0.03)",
                                border: "1px solid rgba(255, 255, 255, 0.1)",
                                borderRadius: "16px",
                                fontSize: "18px",
                                fontWeight: 500
                            }}
                        />
                        <div style={{ position: "absolute", right: 20, top: "50%", transform: "translateY(-50%)", color: "var(--color-accent)", fontSize: 14, fontWeight: 700 }}>
                            {listingSymbol}
                        </div>
                    </div>
                </div>

                {/* Duration Select */}
                <div style={{ marginBottom: 36 }}>
                    <label style={{ display: "block", color: "white", fontSize: 13, fontWeight: 700, marginBottom: 10, opacity: 0.8, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        {t("duration")}
                    </label>
                    <div style={{ position: "relative" }}>
                        <select
                            value={duration}
                            onChange={(e) => setDuration(e.target.value)}
                            className="playlist-modal-input"
                            style={{
                                width: "100%",
                                appearance: "none",
                                padding: "16px",
                                background: "rgba(255, 255, 255, 0.03)",
                                border: "1px solid rgba(255, 255, 255, 0.1)",
                                borderRadius: "16px",
                                cursor: "pointer"
                            }}
                        >
                            <option value="1">{t("resale.days1")}</option>
                            <option value="3">{t("resale.days3")}</option>
                            <option value="7">{t("resale.days7")}</option>
                            <option value="14">{t("resale.days14")}</option>
                            <option value="30">{t("resale.days30")}</option>
                        </select>
                        <div style={{ position: "absolute", right: 20, top: "50%", transform: "translateY(-50%)", pointerEvents: "none", opacity: 0.5 }}>
                            ▼
                        </div>
                    </div>
                </div>

                {/* Action Buttons */}
                <div className="resale-modal-actions" style={{ display: "flex", gap: 16 }}>
                    <Button
                        variant="ghost"
                        onClick={onClose}
                        style={{
                            flex: 1,
                            padding: "16px",
                            borderRadius: "16px",
                            fontWeight: 600,
                            border: "1px solid rgba(255, 255, 255, 0.05)"
                        }}
                    >
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        onClick={handleList}
                        disabled={pending || paymentAssetsLoading || !price}
                        style={{
                            flex: 1,
                            padding: "16px",
                            borderRadius: "16px",
                            background: "var(--r-primary)",
                            fontWeight: 800,
                            border: "none"
                        }}
                    >
                        {pending ? t("listing") : paymentAssetsLoading ? t("resale.loadingAsset") : t("resale.confirm")}
                    </Button>
                </div>

                {error && (
                    <div style={{
                        marginTop: 24,
                        padding: "16px",
                        borderRadius: "16px",
                        background: "rgba(239, 68, 68, 0.08)",
                        border: "1px solid rgba(239, 68, 68, 0.15)",
                        color: "#f87171",
                        fontSize: 14,
                        lineHeight: 1.5
                    }}>
                        {error.message}
                    </div>
                )}
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
}

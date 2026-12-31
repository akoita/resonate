"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import { useZeroDev } from "../components/auth/ZeroDevProviderClient";
import { ContentProtectionABI, getAddresses } from "../contracts_abi";
import { formatPaymentAmountWithSymbol, paymentAssetSupportsSurface } from "../lib/payments";
import { usePaymentAssets, usePaymentQuote } from "./usePaymentAssets";
import { useTrustTier } from "./useTrustTier";

function multiplyDecimalString(value: string | null | undefined, multiplier: number): string | null {
  const trimmed = value?.trim();
  if (!trimmed || multiplier <= 0) return null;
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return trimmed;

  const [whole, fractional = ""] = trimmed.split(".");
  const scale = 10n ** BigInt(fractional.length);
  const baseUnits = BigInt(whole) * scale + BigInt(fractional || "0");
  const multiplied = baseUnits * BigInt(multiplier);
  const multipliedWhole = multiplied / scale;
  const multipliedFractional = multiplied % scale;

  if (fractional.length === 0) return multipliedWhole.toString();

  const fractionalText = multipliedFractional
    .toString()
    .padStart(fractional.length, "0")
    .replace(/0+$/, "");

  return fractionalText ? `${multipliedWhole}.${fractionalText}` : multipliedWhole.toString();
}

/**
 * The Content Protection deposit an upload of `trackCount` tracks takes: whether
 * there is one, in which asset, and how much (#3032). `uploadId` names the
 * release: confirming the deposit of one never confirms another.
 */
export function usePublishDeposit(trackCount: number, uploadId: string) {
  const { chainId, publicClient } = useZeroDev();
  const { trustTier, loading: trustLoading } = useTrustTier();
  const [stableStakeAmountUnits, setStableStakeAmountUnits] = useState<bigint | null | undefined>(undefined);
  const { assets: paymentAssets } = usePaymentAssets(chainId);
  const preferredStableStakeAsset = paymentAssets.find((asset) => {
    return asset.kind === "stablecoin" && paymentAssetSupportsSurface(asset, "upload_stake");
  }) ?? null;

  // Stake is required unless tier is verified (waived) or trust data is still loading
  const stakeRequired = Boolean(!trustLoading && trustTier && trustTier.stakeAmountWei !== "0");
  const stakeTrackCount = Math.max(trackCount, 1);
  const { quotes: stableStakeQuotes, loading: stableStakeQuoteLoading } = usePaymentQuote({
    amountUsd: stakeRequired ? multiplyDecimalString(trustTier?.stakeAmountUsd ?? null, stakeTrackCount) : null,
    chainId,
    assetId: preferredStableStakeAsset?.assetId,
    surface: "upload_stake",
  });
  const quotedStableStakeAmountUnits = stableStakeQuotes[0]?.amountUnits
    ? BigInt(stableStakeQuotes[0].amountUnits)
    : null;
  const contractStableStakeAmountUnits =
    stableStakeAmountUnits && stableStakeAmountUnits > 0n
      ? stableStakeAmountUnits * BigInt(stakeTrackCount)
      : null;
  const effectiveStableStakeAmountUnits = contractStableStakeAmountUnits
    ? [contractStableStakeAmountUnits, quotedStableStakeAmountUnits]
        .filter((amount): amount is bigint => Boolean(amount && amount > 0n))
        .reduce<bigint>((max, amount) => (amount > max ? amount : max), contractStableStakeAmountUnits)
    : null;
  const stableStakeRequirement = preferredStableStakeAsset && effectiveStableStakeAmountUnits && effectiveStableStakeAmountUnits > 0n
    ? {
        asset: preferredStableStakeAsset,
        amountUnits: effectiveStableStakeAmountUnits,
      }
    : null;
  const stakeAssetLabel = stableStakeRequirement
    ? formatPaymentAmountWithSymbol(
        stableStakeRequirement.amountUnits,
        stableStakeRequirement.asset.decimals,
        stableStakeRequirement.asset.symbol,
      )
    : null;
  const maxListingPriceLabel = stableStakeRequirement && trustTier && !trustTier.maxListingPriceUncapped
    ? formatPaymentAmountWithSymbol(
        stableStakeRequirement.amountUnits * BigInt(trustTier.maxPriceMultiplier),
        stableStakeRequirement.asset.decimals,
        stableStakeRequirement.asset.symbol,
      )
    : null;
  const lookupPending = Boolean(
    preferredStableStakeAsset &&
      (stableStakeAmountUnits === undefined || stableStakeQuoteLoading)
  );

  // Seeing the deposit is confirmed for one release and amount: another asks again.
  const amountKey = `${uploadId}-${stakeAssetLabel ?? "native"}-${stakeTrackCount}-${stakeRequired}`;
  const [acknowledgedKey, setAcknowledgedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!preferredStableStakeAsset || !publicClient) {
      setStableStakeAmountUnits(null);
      return;
    }

    let cancelled = false;
    setStableStakeAmountUnits(undefined);
    try {
      const addresses = getAddresses(chainId);
      if (addresses.contentProtection === "0x0000000000000000000000000000000000000000") {
        setStableStakeAmountUnits(null);
        return;
      }

      publicClient.readContract({
        address: addresses.contentProtection,
        abi: ContentProtectionABI,
        functionName: "stakeAmountsByToken",
        args: [preferredStableStakeAsset.tokenAddress as Address],
      })
        .then((amount) => {
          if (!cancelled) setStableStakeAmountUnits(amount as bigint);
        })
        .catch(() => {
          if (!cancelled) setStableStakeAmountUnits(null);
        });
    } catch {
      setStableStakeAmountUnits(null);
    }

    return () => {
      cancelled = true;
    };
  }, [chainId, preferredStableStakeAsset, publicClient]);

  return {
    chainId,
    trustTier,
    trustLoading,
    lookupPending,
    stakeRequired,
    stakeTrackCount,
    stableStakeRequirement,
    stakeAssetLabel,
    maxListingPriceLabel,
    amountKey,
    ready: !stakeRequired || (!lookupPending && acknowledgedKey === amountKey),
    acknowledge: () => setAcknowledgedKey(amountKey),
  };
}

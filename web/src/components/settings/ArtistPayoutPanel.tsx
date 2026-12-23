"use client";

import { useEffect, useRef, useState } from "react";
import { fetchPayoutEligibility, getArtistMe, type ArtistProfile, type PayoutEligibility } from "../../lib/api";
import { useAuth } from "../auth/AuthProvider";
import { useProductSurfaces } from "../../hooks/useProductSurfaces";
import HumanVerificationCard from "../disputes/HumanVerificationCard";
import { PayoutEligibilityNotice } from "../payments/PayoutEligibilityNotice";

type Props = { token: string | null | undefined };

/**
 * Settings, Get paid, for an artist (#3031): where earnings go, what still
 * blocks a payout, and the verified-human check. Artist setup used to ask for
 * all of this before the first upload. It shows only while something on this
 * deployment can actually earn money.
 */
export default function ArtistPayoutPanel({ token }: Props) {
  // The verified-human check belongs to the account's own wallet, not to the payout address.
  const { address } = useAuth();
  const { surfaces } = useProductSurfaces();
  const canEarn = surfaces.showsPledging || surfaces.paidCollects || surfaces.stemPurchases;
  const [artist, setArtist] = useState<ArtistProfile | null>(null);
  const [eligibility, setEligibility] = useState<PayoutEligibility | null>(null);
  const [checks, setChecks] = useState(0);
  const verification = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token || !canEarn) return;
    let cancelled = false;
    getArtistMe(token).then(
      (profile) => {
        if (!cancelled) setArtist(profile);
      },
      () => {},
    );
    fetchPayoutEligibility(token).then(
      (result) => {
        if (!cancelled) setEligibility(result);
      },
      () => {
        if (!cancelled) setEligibility(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, canEarn, checks]);

  if (!canEarn || !artist) return null;

  return (
    <section className="email-notices" aria-labelledby="artist-payout-title" data-testid="artist-payout" style={{ marginTop: 32 }}>
      <h3 id="artist-payout-title" style={{ margin: 0, fontSize: "1.15rem" }}>Your artist payouts</h3>
      {artist.payoutAddress ? (
        <>
          <div className="email-notices__address">
            <span className="email-notices__address-text">{artist.payoutAddress}</span>
          </div>
          <p className="email-notices__hint">
            Artist earnings go to this address. It was set when you created your artist profile.
          </p>
        </>
      ) : (
        <p className="email-notices__note">Your artist profile has no payout address yet. Contact support to add one.</p>
      )}
      <PayoutEligibilityNotice
        eligibility={eligibility}
        onVerifyHuman={
          address
            ? () => verification.current?.scrollIntoView({ behavior: "smooth", block: "center" })
            : undefined
        }
      />
      {address && eligibility && !eligibility.eligible ? (
        <div ref={verification}>
          <HumanVerificationCard
            walletAddress={address}
            onVerified={() => setChecks((count) => count + 1)}
            compact
          />
        </div>
      ) : null}
    </section>
  );
}

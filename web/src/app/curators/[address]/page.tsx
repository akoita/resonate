"use client";

import { Suspense, useCallback, useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "../../../components/auth/AuthProvider";
import HumanVerificationCard from "../../../components/disputes/HumanVerificationCard";
import { getCuratorProfile, type CuratorProfile } from "../../../lib/api";
import { activeLocale } from "../../../i18n/format";

function CuratorProfilePageContent() {
  const t = useTranslations("Curators");
  const params = useParams<{ address: string }>();
  const searchParams = useSearchParams();
  const { address: connectedAddress } = useAuth();
  const walletAddress = String(params.address || "").toLowerCase();
  const [profile, setProfile] = useState<CuratorProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const showVerify = searchParams.get("verify") === "1";
  const isOwner = connectedAddress?.toLowerCase() === walletAddress;

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      const next = await getCuratorProfile(walletAddress);
      setProfile(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profile.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [walletAddress, t]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  if (loading) {
    return <div style={{ padding: "48px 24px", textAlign: "center", opacity: 0.65 }}>{t("profile.loading")}</div>;
  }

  if (!profile) {
    return <div style={{ padding: "48px 24px", textAlign: "center", opacity: 0.65 }}>{error || t("profile.unavailable")}</div>;
  }

  return (
    <div style={{ maxWidth: "1100px", margin: "0 auto", padding: "32px 20px 64px" }}>
      <div style={{ marginBottom: "28px" }}>
        <div style={{ fontSize: "12px", letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.55 }}>{t("profile.eyebrow")}</div>
        <h1 style={{ margin: "8px 0 10px", fontSize: "36px" }}>{t("profile.title")}</h1>
        <p style={{ margin: 0, opacity: 0.72, maxWidth: "760px", lineHeight: 1.6 }}>
          {t("profile.lead", { walletAddress })}
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "14px", marginBottom: "24px" }}>
        <StatCard label={t("profile.rawScore")} value={String(profile.score)} accent={profile.score >= 0 ? "#10b981" : "#ef4444"} />
        <StatCard label={t("profile.effectiveScore")} value={String(profile.effectiveScore)} accent="#60a5fa" />
        <StatCard label={t("profile.reportsFiled")} value={String(profile.reportsFiled)} accent="#f59e0b" />
        <StatCard label={t("profile.tier")} value={profile.stakeTier.label} accent="#f472b6" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.35fr) minmax(320px, 0.85fr)", gap: "20px" }}>
        <div style={{ display: "grid", gap: "20px" }}>
          <section style={panelStyle}>
            <h2 style={sectionTitleStyle}>{t("profile.performance")}</h2>
            <div style={metricRowStyle}>
              <span>{t("profile.successful")}</span>
              <strong>{profile.successfulFlags}</strong>
            </div>
            <div style={metricRowStyle}>
              <span>{t("profile.rejected")}</span>
              <strong>{profile.rejectedFlags}</strong>
            </div>
            <div style={metricRowStyle}>
              <span>{t("profile.active")}</span>
              <strong>{profile.activeReports}</strong>
            </div>
            <div style={metricRowStyle}>
              <span>{t("profile.bounties")}</span>
              <strong>{profile.totalBounties}</strong>
            </div>
            <div style={metricRowStyle}>
              <span>{t("profile.decay")}</span>
              <strong>{profile.decayPenalty}</strong>
            </div>
            <div style={metricRowStyle}>
              <span>{t("profile.resolution")}</span>
              <strong>{profile.resolutionRate == null ? "—" : `${Math.round(profile.resolutionRate * 100)}%`}</strong>
            </div>
            <div style={metricRowStyle}>
              <span>{t("profile.lastActive")}</span>
              <strong>{profile.lastActiveAt ? new Date(profile.lastActiveAt).toLocaleDateString(activeLocale()) : "—"}</strong>
            </div>
          </section>

          <section style={panelStyle}>
            <h2 style={sectionTitleStyle}>{t("profile.badges")}</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
              {profile.badges.map((badge) => (
                <div key={badge.key} style={{
                  padding: "10px 12px",
                  borderRadius: "14px",
                  border: "1px solid rgba(255,255,255,0.1)",
                  background:
                    badge.tone === "success"
                      ? "rgba(16,185,129,0.1)"
                      : badge.tone === "warning"
                        ? "rgba(245,158,11,0.1)"
                        : "rgba(255,255,255,0.04)",
                  minWidth: "180px",
                }}>
                  <div style={{ fontWeight: 600, marginBottom: "4px" }}>{badge.label}</div>
                  <div style={{ fontSize: "12px", opacity: 0.7, lineHeight: 1.45 }}>{badge.description}</div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div style={{ display: "grid", gap: "20px" }}>
          <section style={panelStyle}>
            <h2 style={sectionTitleStyle}>{t("profile.policy")}</h2>
            <p style={{ marginTop: 0, opacity: 0.78, lineHeight: 1.55 }}>{profile.stakeTier.description}</p>
            <div style={metricRowStyle}>
              <span>{t("profile.multiplier")}</span>
              <strong>{profile.stakeTier.multiplierBps / 100}%</strong>
            </div>
            <div style={metricRowStyle}>
              <span>{t("profile.poh")}</span>
              <strong>{profile.requiresHumanVerification ? t("profile.requiredNow") : t("profile.notRequired")}</strong>
            </div>
          </section>

          {isOwner ? (
            <HumanVerificationCard walletAddress={walletAddress} onVerified={loadProfile} />
          ) : showVerify ? (
            <section style={panelStyle}>
              <h2 style={sectionTitleStyle}>{t("profile.verification")}</h2>
              <p style={{ margin: 0, opacity: 0.72, lineHeight: 1.6 }}>
                {t("profile.connectMatching")}
              </p>
            </section>
          ) : null}

          <section style={panelStyle}>
            <h2 style={sectionTitleStyle}>{t("profile.related")}</h2>
            <div style={{ display: "grid", gap: "10px" }}>
              <Link href="/disputes" style={linkStyle}>{t("profile.openDashboard")}</Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div style={{
      borderRadius: "20px",
      padding: "20px",
      background: "rgba(255,255,255,0.04)",
      border: "1px solid rgba(255,255,255,0.08)",
    }}>
      <div style={{ fontSize: "12px", opacity: 0.6, textTransform: "uppercase", letterSpacing: "0.08em" }}>{label}</div>
      <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "8px", color: accent }}>{value}</div>
    </div>
  );
}

const panelStyle: CSSProperties = {
  borderRadius: "22px",
  padding: "22px",
  border: "1px solid rgba(255,255,255,0.08)",
  background: "rgba(12, 12, 12, 0.68)",
};

const sectionTitleStyle: CSSProperties = {
  marginTop: 0,
  marginBottom: "16px",
  fontSize: "20px",
};

const metricRowStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: "16px",
  padding: "10px 0",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
};

const linkStyle: CSSProperties = {
  color: "#93c5fd",
  textDecoration: "none",
};

// useSearchParams() bails this page out of static prerendering up to the nearest
// Suspense boundary, so the boundary lives here rather than around the whole app
// shell (#2290). The fallback is empty on purpose: the shell chrome stays inline.
export default function CuratorProfilePage() {
  return (
    <Suspense fallback={null}>
      <CuratorProfilePageContent />
    </Suspense>
  );
}

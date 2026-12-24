"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "../../../components/auth/AuthProvider";
import {
  ApiRequestError,
  createArtist,
  getArtistMe,
  getArtistParticipation,
  getMyInvitations,
  getRegistrationStatus,
  redeemInvitation,
  updateArtistProfile,
  uploadArtistImage,
  type ArtistProfile,
  type ArtistUploadsFor,
} from "../../../lib/api";
import { INVITE_STATUS_MESSAGES } from "../../../lib/invitationCopy";
import { singleProfileLink } from "../../../lib/artistProfileForm";
import { artistInitials } from "../../../lib/artistPicture";
import { localReturnPath } from "../../../lib/returnPath";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { useToast } from "../../../components/ui/Toast";
import AuthGate from "../../../components/auth/AuthGate";
import { UploadsForChoice } from "../../../components/artist/UploadsForChoice";
import { ArtistPicturePicker } from "../../../components/artist/ArtistPicturePicker";
import { refreshAccountName } from "../../../hooks/useAccountName";
import { recordProductAnalytics } from "../../../lib/productAnalytics";
import { ArtistParticipationPanel } from "../../../components/participation/ArtistParticipationPanel";
import styles from "./onboarding.module.css";

const INVITE_CODE_SHAPE = "XXXX-XXXX-XXXX";
const UPLOAD_PATH = "/artist/upload";
const NAME_MAX_LENGTH = 50;
const BIO_MAX_LENGTH = 160;

/** #2666: whether this artist still has to accept the current participation agreement. */
async function needsAgreement(token: string, artistId: string): Promise<boolean> {
  try {
    const status = await getArtistParticipation(token, artistId);
    return status.required && status.needsAcceptance;
  } catch {
    // Uploads re-check on the server; a failed read never blocks the way on.
    return false;
  }
}

function SetupCard({ step, title, lede, children }: { step?: 1 | 2; title: string; lede: string; children: ReactNode }) {
  const t = useTranslations("ArtistSetup");
  return (
    <section className={styles.card} aria-labelledby="artist-setup-title">
      {step ? (
        <p className={styles.steps}>
          <span className={styles.dot} data-on />
          <span className={styles.dot} data-on={step === 2 || undefined} />
          {t("step", { step })}
        </p>
      ) : null}
      <header className={styles.header}>
        <h1 id="artist-setup-title" className={styles.title} tabIndex={-1}>{title}</h1>
        <p className={styles.lede}>{lede}</p>
      </header>
      {children}
    </section>
  );
}

function ArtistOnboardingPageContent() {
  const t = useTranslations("ArtistSetup");
  const { token, address, role } = useAuth();
  const router = useRouter();
  const nextPath = localReturnPath(useSearchParams().get("returnUrl")) ?? UPLOAD_PATH;
  const { addToast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** Asked first: the words and the suggested credit depend on it. */
  const [uploadsFor, setUploadsFor] = useState<ArtistUploadsFor | null>(null);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [link, setLink] = useState("");
  const [picture, setPicture] = useState<File | null>(null);
  const [nameError, setNameError] = useState(false);
  const [linkError, setLinkError] = useState(false);
  // #2662: during the invitation-only preview an artist profile needs a
  // founding-artist invitation. The server enforces it; this shows the form.
  const [needsInvitation, setNeedsInvitation] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  const [artist, setArtist] = useState<ArtistProfile | null>(null);
  // #2666: step 2, the participation agreement and consent choices.
  const [step, setStep] = useState<"profile" | "agreement" | "done">("profile");
  /** False for an artist who came back only to accept a new version of the agreement. */
  const [isNewArtist, setIsNewArtist] = useState(false);

  // A new step starts at its top, and a screen reader hears its title.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    const title = document.getElementById("artist-setup-title");
    // The page scrolls inside the app frame on phones, so the window is not enough.
    title?.closest("section")?.scrollIntoView({ block: "start", behavior: "instant" });
    title?.focus({ preventScroll: true });
  }, [step]);

  // Check if user already has an artist profile
  useEffect(() => {
    let cancelled = false;
    async function checkExistingArtist() {
      if (token) {
        try {
          const existing = await getArtistMe(token);
          if (existing) {
            const agreement = await needsAgreement(token, existing.id);
            if (cancelled) return;
            if (!agreement) {
              router.push(nextPath);
              return;
            }
            setArtist(existing);
            setStep("agreement");
            setIsLoading(false);
            return;
          }
        } catch (err) {
          console.error("Failed to check artist profile:", err);
        }
        if (role !== "admin" && role !== "operator") {
          try {
            const registration = await getRegistrationStatus();
            if (registration.mode === "invite") {
              const mine = await getMyInvitations(token);
              if (!cancelled) setNeedsInvitation(!mine.foundingArtist);
            }
          } catch {
            // The server still refuses a profile without an invitation; the form handles that answer.
          }
        }
      }
      if (!cancelled) setIsLoading(false);
    }
    void checkExistingArtist();
    return () => {
      cancelled = true;
    };
  }, [token, role, router, nextPath]);

  const handleRedeem = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setRedeeming(true);
    setInviteMessage(null);
    try {
      const result = await redeemInvitation(token, inviteCode.trim());
      if (result.status === "redeemed") {
        setNeedsInvitation(false);
        addToast({ type: "success", title: t("inviteAcceptedTitle"), message: t("inviteAcceptedText") });
        return;
      }
      setInviteMessage(
        result.status === "already_member" ? t("inviteIsListener") : INVITE_STATUS_MESSAGES[`invite_${result.status}`],
      );
    } catch (err) {
      setInviteMessage(err instanceof Error ? err.message : t("tryAgain"));
    } finally {
      setRedeeming(false);
    }
  };

  useEffect(() => {
    if (!token || isLoading) return;
    void recordProductAnalytics(token, "onboarding.started", {
      source: "artist_onboarding",
      subjectType: "artist_profile",
      payload: {
        flow: "artist",
      },
    });
    void recordProductAnalytics(token, "onboarding.step_viewed", {
      source: "artist_onboarding",
      subjectType: "artist_profile",
      payload: {
        flow: "artist",
        step: "profile",
        stepIndex: 1,
        stepCount: 2,
      },
    });
  }, [isLoading, token]);

  /** The picture, bio and link are extras: a problem with one never undoes the profile. */
  const saveExtras = async (created: ArtistProfile, profileLink: ReturnType<typeof singleProfileLink>) => {
    if (!token) return created;
    let latest = created;
    let failed = false;
    if (bio.trim() || profileLink) {
      try {
        latest = await updateArtistProfile(token, created.id, {
          ...(bio.trim() ? { summary: bio.trim() } : {}),
          ...profileLink,
        });
      } catch {
        failed = true;
      }
    }
    if (picture) {
      try {
        latest = await uploadArtistImage(token, created.id, picture);
      } catch {
        failed = true;
      }
    }
    if (failed) addToast({ type: "warning", title: t("extrasFailedTitle"), message: t("extrasFailedText") });
    return latest;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !uploadsFor) return;

    const profileLink = link.trim() ? singleProfileLink(link) : null;
    const badName = !name.trim();
    const badLink = Boolean(link.trim()) && !profileLink;
    setNameError(badName);
    setLinkError(badLink);
    if (badName || badLink) {
      document.getElementById(badName ? "artist-name" : "artist-link")?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      void recordProductAnalytics(token, "onboarding.step_completed", {
        source: "artist_onboarding",
        subjectType: "artist_profile",
        payload: {
          flow: "artist",
          step: "profile",
          stepIndex: 1,
          stepCount: 2,
        },
      });

      // The account's own wallet stays the payout address; Settings, Get paid shows it.
      const created = await createArtist(token, {
        displayName: name.trim(),
        uploadsFor,
        ...(address ? { payoutAddress: address } : {}),
      });
      refreshAccountName();
      setIsNewArtist(true);
      setArtist(await saveExtras(created, profileLink));
      void recordProductAnalytics(token, "onboarding.completed", {
        source: "artist_onboarding",
        subjectType: "artist_profile",
        subjectId: created.id,
        payload: {
          flow: "artist",
          stepCount: 2,
        },
      });
      setStep((await needsAgreement(token, created.id)) ? "agreement" : "done");
    } catch (err) {
      if (
        err instanceof ApiRequestError
        && err.status === 403
        && (err.details as { code?: unknown } | null)?.code === "artist_invitation_required"
      ) {
        setNeedsInvitation(true);
        return;
      }
      addToast({
        type: "error",
        title: t("failedTitle"),
        message: err instanceof Error ? err.message : t("tryAgain"),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <AuthGate title={t("signIn")}>
        <p className={styles.loading} role="status">{t("loading")}</p>
      </AuthGate>
    );
  }

  let content: ReactNode;
  if (step === "done" && artist) {
    const isUpload = nextPath === UPLOAD_PATH;
    content = (
      <SetupCard title={t("doneTitle", { name: artist.displayName })} lede={isUpload ? t(`${artist.uploadsFor ?? "own"}.doneUpload`) : t("doneContinue")}>
        <div className={styles.donePicture}>
          {artist.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the artist's own uploaded picture
            <img src={artist.imageUrl} alt="" />
          ) : (
            <span aria-hidden="true">{artistInitials(artist.displayName)}</span>
          )}
        </div>
        <div className={styles.doneActions}>
          <Link href={nextPath} className={`ui-btn ui-btn-primary ${styles.submit}`}>
            {isUpload ? t("uploadFirst") : t("continue")}
          </Link>
          <Link href={`/artist/${encodeURIComponent(artist.id)}`} className={styles.secondary}>{t("seePage")}</Link>
        </div>
      </SetupCard>
    );
  } else if (step === "agreement" && artist && token) {
    content = (
      <SetupCard step={2} title={t("agreementTitle")} lede={t("agreementLede")}>
        <ArtistParticipationPanel
          token={token}
          artistId={artist.id}
          mode="onboarding"
          onAccepted={() => {
            if (isNewArtist) {
              setStep("done");
              return;
            }
            addToast({ type: "success", title: t("acceptedTitle"), message: t("acceptedText") });
            router.push(nextPath);
          }}
        />
      </SetupCard>
    );
  } else if (needsInvitation && token) {
    content = (
      <SetupCard title={t("inviteTitle")} lede={t("inviteLede")}>
        <form onSubmit={handleRedeem} className={styles.form}>
          <div className={styles.field}>
            <label htmlFor="artist-invite-code">{t("inviteCode")}</label>
            <Input
              id="artist-invite-code"
              placeholder={INVITE_CODE_SHAPE}
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
              required
              aria-describedby="artist-invite-status"
            />
            <p id="artist-invite-status" className={styles.hint} role="status">{inviteMessage ?? ""}</p>
          </div>
          <Button type="submit" disabled={redeeming || !inviteCode.trim()} variant="primary" className={styles.submit}>
            {redeeming ? t("inviteChecking") : t("inviteUse")}
          </Button>
        </form>
      </SetupCard>
    );
  } else {
    content = (
      <SetupCard step={1} title={t("profileTitle")} lede={t("profileLede")}>
        <form onSubmit={handleSubmit} className={styles.form} noValidate>
          <UploadsForChoice value={uploadsFor} onChange={setUploadsFor} disabled={isSubmitting} />
          {uploadsFor ? (
          <>
          <ArtistPicturePicker name={name} file={picture} onChange={setPicture} disabled={isSubmitting} />

          <div className={styles.field}>
            <label htmlFor="artist-name">{t(`${uploadsFor}.name`)}</label>
            <Input
              id="artist-name"
              name="artist-name"
              className={`ui-input ${styles.nameInput}`}
              placeholder={t(`${uploadsFor}.namePlaceholder`)}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameError(false);
              }}
              autoComplete="off"
              maxLength={NAME_MAX_LENGTH}
              required
              aria-invalid={nameError || undefined}
              aria-describedby="artist-name-hint"
            />
            <p id="artist-name-hint" className={nameError ? styles.error : styles.hint} role="status">
              {nameError ? t(`${uploadsFor}.nameMissing`) : t(`${uploadsFor}.nameHint`)}
            </p>
          </div>

          <div className={styles.field}>
            <label htmlFor="artist-bio">{t(`${uploadsFor}.bio`)} <span className={styles.optional}>{t("optional")}</span></label>
            <Input
              id="artist-bio"
              name="artist-bio"
              placeholder={t(`${uploadsFor}.bioPlaceholder`)}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              autoComplete="off"
              maxLength={BIO_MAX_LENGTH}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="artist-link">{t("link")} <span className={styles.optional}>{t("optional")}</span></label>
            <Input
              id="artist-link"
              name="artist-link"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t("linkPlaceholder")}
              value={link}
              onChange={(e) => {
                setLink(e.target.value);
                setLinkError(false);
              }}
              autoComplete="url"
              maxLength={2048}
              aria-invalid={linkError || undefined}
              aria-describedby="artist-link-error"
            />
            <p id="artist-link-error" className={styles.error} role="status">{linkError ? t("linkWrong") : ""}</p>
          </div>

          <Button type="submit" disabled={isSubmitting} variant="primary" className={styles.submit}>
            {isSubmitting ? t("saving") : t("continue")}
          </Button>
          <p className={styles.later}>{t("later")}</p>
          </>
          ) : null}
        </form>
      </SetupCard>
    );
  }

  return (
    <AuthGate title={t("signIn")}>
      <div className={styles.page}>{content}</div>
    </AuthGate>
  );
}

// useSearchParams() bails this page out of static prerendering up to the nearest
// Suspense boundary, so the boundary lives here rather than around the whole app
// shell (#2290). The fallback is empty on purpose: the shell chrome stays inline.
export default function ArtistOnboardingPage() {
  return (
    <Suspense fallback={null}>
      <ArtistOnboardingPageContent />
    </Suspense>
  );
}

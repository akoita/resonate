"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../auth/AuthProvider";
import { useToast } from "../ui/Toast";
import { usePlayer } from "../../lib/playerContext";
import {
  getAnalyticsConsentState,
  loadAnalyticsConsent,
  recordAnalyticsConsentDecision,
  resetAnalyticsConsent,
  subscribeToAnalyticsConsent,
  type AnalyticsConsentState,
} from "../../lib/analyticsConsent";

type Submitting = "granted" | "refused" | null;

/** How long someone listens on one page before the question may appear there. */
export const CONSENT_LISTENING_MS = 20_000;

/**
 * Pages that never show the question: setup and upload, where a newcomer is in
 * the middle of a task, and Your listening, which offers the choice in place.
 */
const QUIET_ROUTES = ["/artist/onboarding", "/artist/upload", "/listening"];

export function isConsentQuietRoute(pathname: string): boolean {
  return QUIET_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/** The decision, and one way to record it, for every surface that asks. */
export function useAnalyticsConsentDecision() {
  const { status, token } = useAuth();
  const { addToast } = useToast();
  const [consent, setConsent] = useState<AnalyticsConsentState>(() => getAnalyticsConsentState());
  const [submitting, setSubmitting] = useState<Submitting>(null);
  const [textChanged, setTextChanged] = useState(false);

  useEffect(() => subscribeToAnalyticsConsent(setConsent), []);

  const decide = useCallback(
    async (productAnalytics: boolean): Promise<boolean> => {
      if (!token || submitting) return false;
      setSubmitting(productAnalytics ? "granted" : "refused");
      try {
        const result = await recordAnalyticsConsentDecision(token, productAnalytics);
        if (result.status === "recorded") return true;
        // The wording moved while it was on screen. Show it again and ask
        // again; recording the answer against the new text would attribute
        // it to something this person never read.
        setTextChanged(true);
        addToast({
          type: "info",
          title: "This has been updated",
          message: "What we collect has changed. Please read it once more and choose again.",
        });
      } catch {
        addToast({
          type: "error",
          title: "Choice not saved",
          message: "We could not save your answer. Please try again.",
        });
      } finally {
        setSubmitting(null);
      }
      return false;
    },
    [addToast, submitting, token],
  );

  return { signedIn: status === "authenticated" && Boolean(token), token, consent, submitting, textChanged, decide };
}

/**
 * #1772: the surface where a person actually decides about product analytics.
 *
 * It lives in the app shell rather than in Settings because the decision gates
 * collection everywhere. A material change to the consent text closes the gate
 * for everyone at once; if the only way to answer again were a panel several
 * clicks deep, that would be a silent indefinite blackout instead of a
 * question.
 *
 * Four rules here are requirements, not styling:
 *  - Refusing is exactly as easy as accepting. The two actions are the same
 *    size, the same weight, and neither is preselected. A faint "not now" link
 *    beside a bright button is not a free choice.
 *  - It offers no way out except deciding — no close control, no "ask me
 *    later" — and never returns once a decision exists, including a refusal.
 *    Re-asking someone who said no is nagging, and nagging invalidates the
 *    refusal.
 *  - It does NOT block the app or cover any of it (#3027). It sits in the page
 *    flow under the top bar: no overlay, no backdrop, no focus trap.
 *  - It waits for a calm moment (#3027): the second page someone opens, or 20
 *    seconds of listening. Waiting costs nothing, because no answer means
 *    nothing is measured.
 */
export default function AnalyticsConsentPrompt() {
  const { signedIn, token, consent, submitting, textChanged, decide } = useAnalyticsConsentDecision();

  useEffect(() => {
    if (!signedIn) {
      // Signing out drops the cached decision so the next account is asked on
      // its own terms instead of inheriting this one.
      resetAnalyticsConsent();
      return;
    }
    void loadAnalyticsConsent(token);
  }, [signedIn, token]);

  if (!signedIn) return null;
  return (
    // Keyed by session, so each one counts its own pages and listening. The
    // count starts at sign-in, not when the server's answer arrives.
    <WhenCalm key={token}>
      {consent.known && consent.needsDecision ? (
        <AnalyticsConsentBanner
          textChanged={textChanged}
          submitting={submitting}
          onDecide={(productAnalytics) => void decide(productAnalytics)}
        />
      ) : null}
    </WhenCalm>
  );
}

/** Renders its children from the second page on, or after some listening. */
function WhenCalm({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const { isPlaying } = usePlayer();
  const quiet = isConsentQuietRoute(pathname);
  const [firstPath] = useState(pathname);
  const [due, setDue] = useState(false);
  // Remembered, so going back to the first page doesn't take the question away.
  if (!due && !quiet && pathname !== firstPath) setDue(true);

  useEffect(() => {
    if (due || !isPlaying) return;
    const timer = setTimeout(() => setDue(true), CONSENT_LISTENING_MS);
    return () => clearTimeout(timer);
  }, [due, isPlaying]);

  return due && !quiet ? children : null;
}

/**
 * The banner itself, kept presentational so the "refusing is as easy as
 * accepting" and "no way out but deciding" rules can be asserted in a test
 * without an auth session.
 *
 * A labelled region rather than a dialog: assistive technology gets a named
 * landmark it can jump to and the two actions are in the normal tab order,
 * while sighted users keep full use of the app under it.
 */
export function AnalyticsConsentBanner(props: ConsentChoiceProps) {
  return (
    <section className="analytics-consent-banner" role="region" aria-labelledby="analytics-consent-title">
      <h2 className="analytics-consent-title" id="analytics-consent-title">
        May we measure how you use Resonate?
      </h2>
      <AnalyticsConsentChoice {...props} />
    </section>
  );
}

type ConsentChoiceProps = {
  textChanged: boolean;
  submitting: Submitting;
  onDecide: (productAnalytics: boolean) => void;
};

/**
 * The question's text and its two answers. One sentence first, the full text
 * one tap away in the same place. The full text is the consent text that
 * ANALYTICS_CONSENT_TEXT_VERSION names: the summary must never promise less
 * collection than it describes.
 */
export function AnalyticsConsentChoice({ textChanged, submitting, onDecide }: ConsentChoiceProps) {
  return (
    <>
      {textChanged ? (
        <p className="analytics-consent-notice" role="status">
          What we collect has changed since you were last asked, so please choose again.
        </p>
      ) : null}

      <div className="analytics-consent-body">
        <p>
          We would record things like what you play, save and search for, to improve Resonate and
          give artists grouped insights. It is optional: saying no costs you nothing.
        </p>
        <details className="analytics-consent-details">
          <summary>What this covers</summary>
          <p>
            We would like to record which parts of Resonate you use — starting a track, saving
            something to your library, searching, opening a listing — to improve discovery and
            recommendations, understand which features help, give artists aggregate insights, and
            decide what to build next. If you choose to share your city with a show pledge, we also
            use that city and the confirmed pledge in aggregate artist demand insights. We do not
            infer your location from a wallet, IP address or campaign city. Your city declaration
            expires after 28 days and is removed if you turn usage measurement off.
          </p>
          <p>
            This is entirely optional. Saying no does not disable any feature, change any price, or
            affect your music, your wallet, or your account. It does mean Resonate has less activity
            data to personalize recommendations and improve aggregate insights, so some results may be
            less tailored or complete. You can change your answer whenever you like, in Settings under
            Privacy.{" "}
            <Link href="/help/product-analytics" className="analytics-consent-link">
              Read more about what this covers
            </Link>
            .
          </p>
        </details>
      </div>

      {/* Equal weight, equal size, nothing preselected. Do not demote either
        * action to a ghost button or a link. */}
      <div className="analytics-consent-actions">
        <button
          type="button"
          className="ui-btn ui-btn-primary analytics-consent-action"
          onClick={() => onDecide(false)}
          disabled={submitting !== null}
        >
          {submitting === "refused" ? "Saving..." : "No, do not measure"}
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-primary analytics-consent-action"
          onClick={() => onDecide(true)}
          disabled={submitting !== null}
        >
          {submitting === "granted" ? "Saving..." : "Yes, measure my use"}
        </button>
      </div>
    </>
  );
}

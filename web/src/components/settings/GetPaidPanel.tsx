"use client";

import { useCallback, useEffect, useState } from "react";
import { getPayeeVerification, startPayeeOnboarding, type PayeeVerificationState } from "../../lib/api";
import {
  PAYEE_STATUS_CHIP,
  countryName,
  describePayeeError,
  payeeCountryOptions,
} from "../../lib/payeeVerification";
import { Button } from "../ui/Button";

type Props = { token: string | null | undefined };

export type GetPaidLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; payee: PayeeVerificationState };

export type GetPaidViewProps = {
  load: GetPaidLoad;
  country: string;
  busy: boolean;
  actionError: string | null;
  onCountryChange: (code: string) => void;
  onStart: () => void;
  onRetry: () => void;
};

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

/**
 * #2895: the identity and tax check our payment provider runs before anyone
 * earns money on Resonate. Presentational, so every status is asserted
 * statically; `GetPaidPanel` below owns the requests. The form itself is the
 * provider's: Resonate never sees the documents, tax number or bank details.
 */
export function GetPaidView(props: GetPaidViewProps) {
  const { load, busy, actionError } = props;

  if (load.status === "loading") {
    return (
      <div className="usage-empty" role="status">
        Loading your payout setup...
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div className="usage-error" role="alert">
        <p>{load.message}</p>
        <Button variant="ghost" onClick={props.onRetry}>
          Try again
        </Button>
      </div>
    );
  }

  const { payee } = load;
  const chip = PAYEE_STATUS_CHIP[payee.status];
  const verifiedOn = formatDate(payee.verifiedAt);
  const error = actionError ? (
    <p className="email-notices__error" role="alert">
      {actionError}
    </p>
  ) : null;

  const requirement = payee.required ? (
    <p className="email-notices__promise">
      Required before you can sell stems, open a paid show campaign or receive any earnings.
    </p>
  ) : (
    <p className="email-notices__note">
      Not required yet on this test version: no real money moves here. It will be required before real
      payments open.
    </p>
  );

  const privacy = (
    <p className="email-notices__hint">
      Your legal name, ID document, tax number and bank details go straight to our payment provider. Resonate
      only keeps whether you&apos;re verified and your country. Listening never needs this.
    </p>
  );

  if (payee.status === "not_started") {
    if (!payee.available) {
      return (
        <div className="email-notices" data-state="unavailable">
          {requirement}
          <p className="email-notices__note" role="status">
            Identity checks aren&apos;t open on this deployment yet.
          </p>
        </div>
      );
    }
    const options = payeeCountryOptions();
    return (
      <div className="email-notices" data-state="not-started">
        {requirement}
        <ol className="email-notices__hint">
          <li>Choose the country you live in. It can&apos;t be changed afterwards.</li>
          <li>Our payment provider asks for your legal name, an ID document and your tax details.</li>
          <li>You come back here when it&apos;s done. Checks usually take a few minutes.</li>
        </ol>
        <form
          className="email-notices__form"
          onSubmit={(event) => {
            event.preventDefault();
            props.onStart();
          }}
        >
          <label className="email-notices__label" htmlFor="get-paid-country">
            Country you live in
          </label>
          <select
            id="get-paid-country"
            className="ui-input"
            value={props.country}
            onChange={(event) => props.onCountryChange(event.target.value)}
            disabled={busy}
          >
            <option value="">Choose a country</option>
            {options.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
          <div className="email-notices__actions">
            <button type="submit" className="ui-btn ui-btn-primary" disabled={busy || !props.country}>
              {busy ? "Opening..." : "Start identity check"}
            </button>
          </div>
        </form>
        {error}
        {privacy}
      </div>
    );
  }

  return (
    <div className="email-notices" data-state={payee.status}>
      {requirement}
      <div className="email-notices__address">
        <span className="email-notices__address-text">
          Identity check{payee.country ? ` · ${countryName(payee.country)}` : ""}
        </span>
        <span className="email-notices__chip" data-tone={chip.tone}>
          {chip.label}
        </span>
      </div>
      {payee.status === "verified" ? (
        <p className="email-notices__note" role="status">
          You&apos;re verified{verifiedOn ? ` since ${verifiedOn}` : ""}. Nothing else to do.
        </p>
      ) : null}
      {payee.status === "pending" ? (
        <p className="email-notices__note" role="status">
          You started the check but haven&apos;t finished it. Pick up where you left off.
        </p>
      ) : null}
      {payee.status === "needs_more" ? (
        <p className="email-notices__warning" role="status">
          Our payment provider needs a bit more from you before it can verify you. Selling is paused until then.
        </p>
      ) : null}
      {payee.status === "refused" ? (
        <p className="email-notices__warning" role="status">
          Our payment provider could not verify this account, so it can&apos;t earn money. Contact support from
          Settings → Troubleshooting to review it.
        </p>
      ) : null}
      {(payee.status === "pending" || payee.status === "needs_more") && payee.available ? (
        <div className="email-notices__actions">
          <button type="button" className="ui-btn ui-btn-primary" onClick={props.onStart} disabled={busy}>
            {busy ? "Opening..." : "Continue identity check"}
          </button>
        </div>
      ) : null}
      {error}
      {privacy}
    </div>
  );
}

export default function GetPaidPanel({ token }: Props) {
  const [load, setLoad] = useState<GetPaidLoad>({ status: "loading" });
  const [country, setCountry] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // The first load starts in "loading"; a retry sets it from the click.
  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      setLoad({ status: "ready", payee: await getPayeeVerification(token) });
    } catch {
      setLoad({ status: "error", message: "We couldn't load your payout setup." });
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getPayeeVerification(token).then(
      (payee) => {
        if (!cancelled) setLoad({ status: "ready", payee });
      },
      () => {
        if (!cancelled) setLoad({ status: "error", message: "We couldn't load your payout setup." });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token]);

  const start = async () => {
    if (!token || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const savedCountry = load.status === "ready" ? load.payee.country : null;
      const { url } = await startPayeeOnboarding(token, savedCountry ?? country);
      window.location.assign(url);
    } catch (error) {
      setActionError(describePayeeError(error));
      setBusy(false);
    }
  };

  return (
    <GetPaidView
      load={load}
      country={country}
      busy={busy}
      actionError={actionError}
      onCountryChange={setCountry}
      onStart={() => void start()}
      onRetry={() => {
        setLoad({ status: "loading" });
        void refresh();
      }}
    />
  );
}

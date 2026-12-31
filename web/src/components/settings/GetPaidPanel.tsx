"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { getPayeeVerification, startPayeeOnboarding, type PayeeVerificationState } from "../../lib/api";
import {
  PAYEE_STATUS_CHIP,
  countryName,
  describePayeeError,
  payeeCountryOptions,
} from "../../lib/payeeVerification";
import { Button } from "../ui/Button";
import { activeLocale } from "../../i18n/format";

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
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(activeLocale(), { dateStyle: "medium" });
}

/**
 * #2895: the identity and tax check our payment provider runs before anyone
 * earns money on Resonate. Presentational, so every status is asserted
 * statically; `GetPaidPanel` below owns the requests. The form itself is the
 * provider's: Resonate never sees the documents, tax number or bank details.
 */
export function GetPaidView(props: GetPaidViewProps) {
  const t = useTranslations("GetPaid");
  const tCommon = useTranslations("Common");
  const { load, busy, actionError } = props;

  if (load.status === "loading") {
    return (
      <div className="usage-empty" role="status">
        {t("loading")}
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div className="usage-error" role="alert">
        <p>{load.message}</p>
        <Button variant="ghost" onClick={props.onRetry}>
          {tCommon("tryAgain")}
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
      {t("required")}
    </p>
  ) : (
    <p className="email-notices__note">
      {t("notRequired")}
    </p>
  );

  const privacy = (
    <p className="email-notices__hint">
      {t("privacy")}
    </p>
  );

  if (payee.status === "not_started") {
    if (!payee.available) {
      return (
        <div className="email-notices" data-state="unavailable">
          {requirement}
          <p className="email-notices__note" role="status">
            {t("closed")}
          </p>
        </div>
      );
    }
    const options = payeeCountryOptions();
    return (
      <div className="email-notices" data-state="not-started">
        {requirement}
        <ol className="email-notices__hint">
          <li>{t("step.country")}</li>
          <li>{t("step.documents")}</li>
          <li>{t("step.back")}</li>
        </ol>
        <form
          className="email-notices__form"
          onSubmit={(event) => {
            event.preventDefault();
            props.onStart();
          }}
        >
          <label className="email-notices__label" htmlFor="get-paid-country">
            {t("country")}
          </label>
          <select
            id="get-paid-country"
            className="ui-input"
            value={props.country}
            onChange={(event) => props.onCountryChange(event.target.value)}
            disabled={busy}
          >
            <option value="">{t("chooseCountry")}</option>
            {options.map((option) => (
              <option key={option.code} value={option.code}>
                {option.name}
              </option>
            ))}
          </select>
          <div className="email-notices__actions">
            <button type="submit" className="ui-btn ui-btn-primary" disabled={busy || !props.country}>
              {busy ? t("opening") : t("start")}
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
          {t("check", { isCountry: (payee.country) ? "yes" : "no", countryName: payee.country ? countryName(payee.country) : "" })}
        </span>
        <span className="email-notices__chip" data-tone={chip.tone}>
          {chip.label}
        </span>
      </div>
      {payee.status === "verified" ? (
        <p className="email-notices__note" role="status">
          {t("verified", { isVerifiedOn: (verifiedOn) ? "yes" : "no", verifiedOn: verifiedOn ?? "" })}
        </p>
      ) : null}
      {payee.status === "pending" ? (
        <p className="email-notices__note" role="status">
          {t("unfinished")}
        </p>
      ) : null}
      {payee.status === "needs_more" ? (
        <p className="email-notices__warning" role="status">
          {t("moreNeeded")}
        </p>
      ) : null}
      {payee.status === "refused" ? (
        <p className="email-notices__warning" role="status">
          {t("rejected")}
        </p>
      ) : null}
      {(payee.status === "pending" || payee.status === "needs_more") && payee.available ? (
        <div className="email-notices__actions">
          <button type="button" className="ui-btn ui-btn-primary" onClick={props.onStart} disabled={busy}>
            {busy ? t("opening") : t("continue")}
          </button>
        </div>
      ) : null}
      {error}
      {privacy}
    </div>
  );
}

export default function GetPaidPanel({ token }: Props) {
  const t = useTranslations("GetPaid");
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
      setLoad({ status: "error", message: t("loadFailed") });
    }
  }, [token, t]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getPayeeVerification(token).then(
      (payee) => {
        if (!cancelled) setLoad({ status: "ready", payee });
      },
      () => {
        if (!cancelled) setLoad({ status: "error", message: t("loadFailed") });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, t]);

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

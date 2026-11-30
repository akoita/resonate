// The rule lives in shared client code; this file adds the browser's storage.
import {
  readStoredBillingCurrency as readFrom,
  writeStoredBillingCurrency as writeTo,
  type BillingCurrency,
  type BillingCurrencyStore,
} from "../shared/billingCurrency";

export * from "../shared/billingCurrency";

function browserStore(): BillingCurrencyStore | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** The saved choice, or null (automatic). Uses localStorage unless a store is given. */
export function readStoredBillingCurrency(storage?: Pick<BillingCurrencyStore, "getItem">): BillingCurrency | null {
  return readFrom(storage ?? browserStore());
}

/** Remember the person's choice in this browser. Silently skipped where storage is blocked. */
export function writeStoredBillingCurrency(currency: BillingCurrency, storage?: Pick<BillingCurrencyStore, "setItem">): void {
  writeTo(currency, storage ?? browserStore());
}

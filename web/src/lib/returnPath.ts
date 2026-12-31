/** A `returnUrl` from the address bar, only when it is a page of this app. */
export function localReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/")) return null;
  try {
    const url = new URL(value, "https://app.invalid");
    return url.origin === "https://app.invalid" ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

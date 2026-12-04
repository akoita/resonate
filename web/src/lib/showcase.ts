/**
 * The public showcase (marketing) site, from `NEXT_PUBLIC_SHOWCASE_URL`.
 * Null when it is unset or not an http(s) address, so callers can leave
 * their link out instead of pointing somewhere wrong.
 */
export function showcaseSiteUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_SHOWCASE_URL?.trim() ?? "";
  return /^https?:\/\/[^\s]+$/i.test(url) ? url : null;
}

/** The showcase site's features page ("What's new"): what works today and what's coming. */
export function showcaseFeaturesUrl(): string | null {
  const site = showcaseSiteUrl();
  return site ? `${site.replace(/\/+$/, "")}/features/` : null;
}

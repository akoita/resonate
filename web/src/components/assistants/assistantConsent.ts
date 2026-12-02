import { API_BASE } from "../../lib/api";

/**
 * Where the consent page may send the browser after the listener answers: only
 * back to Resonate's own sign-in server, never to an address the response
 * names elsewhere (#2807).
 */
export function safeResumeUrl(redirectTo: string, apiBase: string = API_BASE): string | null {
  try {
    const target = new URL(redirectTo);
    const api = new URL(apiBase);
    if (target.origin !== api.origin) return null;
    if (target.protocol !== "https:" && target.protocol !== "http:") return null;
    return target.toString();
  } catch {
    return null;
  }
}

/** A short "last used" phrase for Connected assistants. */
export function lastUsedLabel(lastUsedAt: string | null, now: Date = new Date()): string {
  if (!lastUsedAt) return "Not used yet";
  const then = new Date(lastUsedAt);
  const minutes = Math.round((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 2) return "Used just now";
  if (minutes < 60) return `Used ${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Used ${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `Used ${days} day${days === 1 ? "" : "s"} ago`;
  return `Last used ${then.toLocaleDateString()}`;
}

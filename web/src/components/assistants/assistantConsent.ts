import { API_BASE } from "../../lib/api";
import { activeLocale } from "../../i18n/format";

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
  if (hours < 24) return hours === 1 ? `Used ${hours} hour ago` : `Used ${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return days === 1 ? `Used ${days} day ago` : `Used ${days} days ago`;
  return `Last used ${then.toLocaleDateString(activeLocale())}`;
}

/**
 * #3004: the line above the consent card after "Continue with Claude".
 * `linked` needs none: the card itself says who is signed in.
 */
export function claudeNotice(claude: { match: "linked" | "email" | "new"; email: string | null }): string | null {
  const who = claude.email ? ` as ${claude.email}` : "";
  if (claude.match === "email") {
    return `You signed in with Claude${who}. A Resonate account already uses this email: sign in to it to link Claude, then allow.`;
  }
  if (claude.match === "new") {
    return `You signed in with Claude${who}. Create your Resonate account (or sign in) to finish. Your Claude account will then sign you in next time.`;
  }
  return null;
}

/** #3004: why "Continue with Claude" did not finish, from the page's `claude_error`. */
export function claudeErrorMessage(code: string | null): string | null {
  if (code === "cancelled") return "Claude sign-in was cancelled. Sign in to Resonate another way, or cancel.";
  if (code === "unavailable") return "The Resonate account linked to this Claude account can't be used. Contact support, or cancel.";
  if (code === "failed") return "Claude sign-in didn't work this time. Sign in to Resonate another way, or start again from Claude.";
  return null;
}

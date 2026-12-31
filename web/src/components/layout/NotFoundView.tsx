"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { isStaffPage, isStaffRole } from "../../lib/staffPages";
import { openStaffSession } from "../../lib/staffSession";
import { useAuth } from "../auth/AuthProvider";

const RELOADED_KEY = "resonate.staffPageReloaded";
const RELOAD_AGAIN_AFTER_MS = 15_000;

/** False right after reloading this path, so a staff page that really is missing does not reload forever. */
function mayReload(pathname: string): boolean {
  try {
    const [path, at] = JSON.parse(sessionStorage.getItem(RELOADED_KEY) ?? "[]") as [string?, number?];
    if (path === pathname && Date.now() - (at ?? 0) < RELOAD_AGAIN_AFTER_MS) return false;
    sessionStorage.setItem(RELOADED_KEY, JSON.stringify([pathname, Date.now()]));
    return true;
  } catch {
    return false;
  }
}

/**
 * "Page not found", for every address that leads nowhere. Staff pages answer
 * with it too until the web server knows the session, so an admin or operator
 * who lands here on one hands over their session and the page loads again.
 */
export default function NotFoundView() {
  const t = useTranslations("NotFound");
  const pathname = usePathname();
  const { token, role } = useAuth();
  const [outcome, setOutcome] = useState<"asking" | "missing" | "unavailable">("asking");
  const staff = Boolean(token) && isStaffRole(role) && isStaffPage(pathname);
  const opening = staff && outcome === "asking";

  useEffect(() => {
    if (!opening || !token) return;
    let cancelled = false;
    void openStaffSession(token).then((result) => {
      if (cancelled) return;
      if (result === "open" && mayReload(pathname)) window.location.reload();
      else setOutcome(result === "unavailable" ? "unavailable" : "missing");
    });
    return () => {
      cancelled = true;
    };
  }, [opening, pathname, token]);

  if (opening) {
    return (
      <main className="report-page">
        <p role="status">{t("opening")}</p>
      </main>
    );
  }
  if (staff && outcome === "unavailable") {
    return (
      <main className="report-page">
        <h1>{t("unavailableTitle")}</h1>
        <p className="report-page__lead">{t("unavailableLead")}</p>
        <button type="button" className="ui-btn ui-btn-primary" onClick={() => setOutcome("asking")}>
          {t("retry")}
        </button>
      </main>
    );
  }
  return (
    <main className="report-page">
      <h1>{t("title")}</h1>
      <p className="report-page__lead">{t("lead")}</p>
      <p className="report-page__lead">
        <Link href="/">{t("home")}</Link>
      </p>
    </main>
  );
}

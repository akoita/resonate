import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Ratchet for locale-aware formatting (#2936). Numbers, prices and dates go
 * through src/i18n/format.ts with the active locale. These files still pass a
 * hard-coded English locale such as "en-US" or "en-GB" (operator dashboards,
 * admin tools and a few listener dates, migrated later).
 * The list may only shrink: remove a file once it is migrated.
 */
const LEGACY_FILES = new Set([
  "app/admin/assistants/AssistantsView.tsx",
  "app/admin/billing-reconciliation/reconciliation.ts",
  "app/admin/credit-requests/amount.ts",
  "app/admin/notices/NoticeComposer.tsx",
  "app/admin/notices/SentNoticesList.tsx",
  "app/admin/users/UsersView.tsx",
  "app/analytics/agent-quality/DiscoveryQualitySections.tsx",
  "app/page.tsx",
  "components/admin/CommunityCohortOperationsPanel.tsx",
  "components/admin/CommunityModerationDashboard.tsx",
  "components/analytics/AgentQualityDashboard.tsx",
  "components/analytics/ArtistAnalyticsDashboard.tsx",
  "components/home/LiveEventRail.tsx",
  "components/shows/CampaignDetailHero.tsx",
  "components/shows/CampaignHero.tsx",
  "lib/listeningStats.ts",
  "lib/previewMeasures.ts",
  "lib/resonanceStory.ts",
  "lib/shows.ts",
]);

const SRC = path.resolve(__dirname, "..");
const HARDCODED = /["'`]en-[A-Z]{2}["'`]/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "node_modules" ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("hard-coded English locale in formatting (#2936)", () => {
  const offenders = sourceFiles(SRC)
    .filter((file) => HARDCODED.test(readFileSync(file, "utf8")))
    .map((file) => path.relative(SRC, file).split(path.sep).join("/"))
    .sort();

  it("appears only in files not migrated yet", () => {
    expect(offenders.filter((file) => !LEGACY_FILES.has(file))).toEqual([]);
  });

  it("keeps the legacy list honest: a migrated file leaves it", () => {
    expect([...LEGACY_FILES].filter((file) => !offenders.includes(file))).toEqual([]);
  });
});

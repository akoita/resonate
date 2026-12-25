import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { routeTitleKey } from "../components/layout/Topbar";
import { config } from "../proxy";
import { STAFF_PAGE_ROOTS, isStaffPage } from "./staffPages";

const APP_DIR = path.join(process.cwd(), "src/app");

describe("staff pages", () => {
  it("are all checked by the proxy", () => {
    expect(config.matcher).toEqual(STAFF_PAGE_ROOTS.map((root) => `${root}/:path*`));
  });

  it("include every page with an admin segment", () => {
    const pages = readdirSync(APP_DIR, { recursive: true, encoding: "utf8" })
      .filter((file) => path.basename(file) === "page.tsx")
      .map((file) => `/${path.dirname(file).split(path.sep).filter((part) => !part.startsWith("(")).join("/")}`)
      .filter((route) => /\/(admin|operator|staff)(\/|$)/.test(route));
    expect(pages.length).toBeGreaterThan(15);
    expect(pages.filter((route) => !isStaffPage(route))).toEqual([]);
  });

  it("do not swallow neighbours", () => {
    expect(isStaffPage("/administration")).toBe(false);
    expect(isStaffPage("/disputes")).toBe(false);
  });

  it("are named in the top bar for staff only", () => {
    expect(routeTitleKey("/admin/support", "operator")).toBe("support");
    expect(routeTitleKey("/admin/support", "listener")).toBe("discover");
    expect(routeTitleKey("/admin/support")).toBe("discover");
  });
});

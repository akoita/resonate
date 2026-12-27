import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../i18n/messages/en.json";
import { PunchlineDropHolders } from "./PunchlineDropHolders";
import type { PunchlineDropHolders as DropHolders } from "../../lib/api";

function render(holders: DropHolders) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <PunchlineDropHolders holders={holders} />
    </NextIntlClientProvider>,
  );
}

const moment = (overrides: Partial<DropHolders["moments"][number]> = {}) => ({
  momentId: "m1",
  title: "First hook",
  editionSize: 100,
  holders: 0,
  pending: 0,
  freeClaims: 0,
  paidCollects: 0,
  publicHolders: [],
  privateHolders: 0,
  ...overrides,
});

describe("PunchlineDropHolders", () => {
  it("says so when nobody holds a moment yet", () => {
    const html = render({ dropId: "d1", collectors: 0, completeSets: 0, moments: [moment()] });
    expect(html).toContain("Nobody holds a moment from this drop yet.");
  });

  it("names public holders, counts the others and explains why", () => {
    const html = render({
      dropId: "d1",
      collectors: 3,
      completeSets: 1,
      moments: [
        moment({
          holders: 3,
          pending: 1,
          freeClaims: 3,
          paidCollects: 1,
          privateHolders: 2,
          publicHolders: [
            { userId: "u 1", displayName: "Open Fan", avatarUrl: null, editionNumber: 7 },
          ],
        }),
      ],
    });
    expect(html).toContain("3 fans hold a moment");
    expect(html).toContain("1 complete set");
    expect(html).toContain("3 of 100 held");
    expect(html).toContain("3 claimed free · 1 bought");
    expect(html).toContain("1 waiting for delivery");
    expect(html).toContain('href="/community/profile/u%201"');
    expect(html).toContain("Open Fan");
    expect(html).toContain("edition 7");
    expect(html).toContain("2 fans keep their collection private");
    expect(html).toContain("public profile");
  });
});

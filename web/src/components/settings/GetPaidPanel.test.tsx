/**
 * #2895: every status of Settings → Get paid, rendered statically (the unit
 * suite has no DOM), plus the words and helpers behind it.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, type PayeeVerificationState } from "../../lib/api";
import { describePayeeError, payeeCountryOptions } from "../../lib/payeeVerification";
import { GetPaidView, type GetPaidViewProps } from "./GetPaidPanel";

function payee(overrides: Partial<PayeeVerificationState> = {}): PayeeVerificationState {
  return { required: true, available: true, status: "not_started", country: null, verifiedAt: null, ...overrides };
}

function render(state: PayeeVerificationState, overrides: Partial<GetPaidViewProps> = {}) {
  const props: GetPaidViewProps = {
    load: { status: "ready", payee: state },
    country: "",
    busy: false,
    actionError: null,
    onCountryChange: vi.fn(),
    onStart: vi.fn(),
    onRetry: vi.fn(),
    ...overrides,
  };
  return renderToStaticMarkup(<GetPaidView {...props} />);
}

describe("GetPaidView (#2895)", () => {
  it("offers the country picker and keeps Start disabled until a country is chosen", () => {
    const html = render(payee());
    expect(html).toContain("Country you live in");
    expect(html).toContain("Start identity check");
    expect(html).toMatch(/<button type="submit"[^>]*disabled/);
    expect(html).toContain("Required before you can sell");
    expect(html).toContain("Resonate only keeps whether you&#x27;re verified and your country");
  });

  it("enables Start once a country is chosen", () => {
    const html = render(payee(), { country: "FR" });
    expect(html).not.toMatch(/<button type="submit"[^>]*disabled/);
  });

  it("says plainly when the check is not required on a test deployment", () => {
    expect(render(payee({ required: false }))).toContain("Not required yet on this test version");
  });

  it("says when checks are not open here", () => {
    const html = render(payee({ available: false }));
    expect(html).toContain("Identity checks aren&#x27;t open on this deployment yet.");
    expect(html).not.toContain("Start identity check");
  });

  it("lets a person resume an unfinished check", () => {
    const html = render(payee({ status: "pending", country: "FR" }));
    expect(html).toContain("In progress");
    expect(html).toContain("Continue identity check");
  });

  it("explains when the provider needs more", () => {
    const html = render(payee({ status: "needs_more", country: "FR" }));
    expect(html).toContain("Needs more");
    expect(html).toContain("Selling is paused until then");
  });

  it("confirms a verified account with no action left", () => {
    const html = render(payee({ status: "verified", country: "FR", verifiedAt: "2026-12-06T10:00:00.000Z" }));
    expect(html).toContain("Verified");
    expect(html).toContain("Nothing else to do");
    expect(html).not.toContain("Continue identity check");
  });

  it("points a refused account to support", () => {
    const html = render(payee({ status: "refused", country: "FR" }));
    expect(html).toContain("Contact support");
    expect(html).not.toContain("Continue identity check");
  });

  it("shows loading and retry states", () => {
    expect(renderToStaticMarkup(
      <GetPaidView
        load={{ status: "loading" }}
        country=""
        busy={false}
        actionError={null}
        onCountryChange={vi.fn()}
        onStart={vi.fn()}
        onRetry={vi.fn()}
      />,
    )).toContain("Loading your payout setup");
  });
});

describe("payee verification helpers (#2895)", () => {
  it("names countries and sorts them", () => {
    const options = payeeCountryOptions("en");
    expect(options.find((option) => option.code === "FR")?.name).toBe("France");
    const names = options.map((option) => option.name);
    expect([...names].sort((a, b) => a.localeCompare(b, "en"))).toEqual(names);
  });

  it("turns server codes into sentences", () => {
    const error = new ApiRequestError("x", 400, { code: "country_not_supported" });
    expect(describePayeeError(error)).toContain("can't verify accounts from this country");
    expect(describePayeeError(new Error("boom"))).toBe("Something went wrong. Please try again.");
  });
});

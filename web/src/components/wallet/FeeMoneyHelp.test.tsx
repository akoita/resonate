import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../i18n/messages/en.json";
import { FeeMoneyHelpView, type FeeMoneyHelpViewProps } from "./FeeMoneyHelp";

const render = (props: Partial<FeeMoneyHelpViewProps>) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en}>
      <FeeMoneyHelpView
        gap="missing"
        address="0xabc"
        testMoney
        faucet={{ url: "https://faucets.example", networkName: "Base Sepolia" }}
        canClaim={false}
        state="idle"
        copied={false}
        onGet={() => {}}
        onCopy={() => {}}
        {...props}
      />
    </NextIntlClientProvider>,
  );

describe("FeeMoneyHelp", () => {
  it("offers the free test money first when it is still waiting", () => {
    const html = render({ canClaim: true });
    expect(html).toContain("Get my test money");
    expect(html).not.toContain("<details open");
  });

  it("opens the steps when there is nothing left to claim", () => {
    const html = render({ gap: "used" });
    expect(html).not.toContain("Get my test money");
    expect(html).toContain("<details open");
    expect(html).toContain('href="https://faucets.example"');
    expect(html).toContain("0xabc");
    expect(html).toContain("Base Sepolia");
  });

  it("keeps the steps, without a second button, where the page has its own", () => {
    const html = render({ canClaim: true, buttonElsewhere: true });
    expect(html).not.toContain("Get my test money");
    expect(html).toContain("Get some yourself, free");
  });

  it("never offers test money on a real network", () => {
    const html = render({ testMoney: false, faucet: null });
    expect(html).not.toMatch(/test money|free/i);
    expect(html).toContain("0xabc");
  });

  it("says when the money is there", () => {
    expect(render({ state: "ready" })).toContain("Your test money is here.");
  });
});

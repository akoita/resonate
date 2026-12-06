/**
 * #2876: the steps of "Continue with email", rendered statically (the unit
 * suite has no DOM), and what the dialog does with each sign-in outcome.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./AuthProvider", () => ({ useAuth: () => ({}) }));

import { EmailSignInView, afterEmailSignIn, type EmailSignInViewProps } from "./EmailSignInDialog";

function render(props: Partial<EmailSignInViewProps>) {
  const noop = vi.fn();
  return renderToStaticMarkup(
    <EmailSignInView
      ids="t"
      step="email"
      email=""
      code=""
      inviteCode=""
      sentTo=""
      busy={false}
      problem={null}
      resent={false}
      onEmail={noop}
      onCode={noop}
      onInviteCode={noop}
      onSendCode={noop}
      onResend={noop}
      onStartOver={noop}
      onCheckCode={noop}
      onFinish={noop}
      {...props}
    />,
  );
}

describe("EmailSignInView", () => {
  it("asks for the email address first, with the legal note next to the button", () => {
    const html = render({ step: "email", email: "ada@example.com" });
    expect(html).toContain("Email address");
    expect(html).toContain("Send code");
    expect(html).toContain('autoComplete="email"');
    expect(html).toContain('href="/terms"');
    expect(html).not.toContain("Invitation code");
  });

  it("keeps Send code disabled without an address or while sending", () => {
    expect(render({ step: "email", email: " " })).toMatch(/<button type="submit"[^>]*disabled=""/);
    expect(render({ step: "email", email: "ada@example.com", busy: true })).toContain("Sending…");
  });

  it("asks for the code, names the address and lets the phone fill it in", () => {
    const html = render({ step: "code", sentTo: "ada@example.com", code: "123456" });
    expect(html).toContain("<strong>ada@example.com</strong>");
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain("Send a new code");
    expect(html).toContain("Use another address");
  });

  it("asks a new account for its invitation code as the last step", () => {
    const html = render({ step: "invite", inviteCode: "ABCD", problem: "Sign-up is by invitation." });
    expect(html).toContain("Your email is confirmed.");
    expect(html).toContain("Invitation code");
    expect(html).toContain("Create account");
    expect(html).toContain("Sign-up is by invitation.");
  });

  it("announces a new code in the status line", () => {
    expect(render({ step: "code", resent: true })).toMatch(/role="status">We sent a new code\.</);
  });
});

describe("afterEmailSignIn", () => {
  it("closes when the person is signed in", () => {
    expect(afterEmailSignIn({ ok: true }, "code")).toEqual({ close: true });
  });

  it("moves to the invitation step when a new account needs a code", () => {
    expect(afterEmailSignIn({ ok: false, message: "By invitation.", errorCode: "invite_required" }, "code"))
      .toEqual({ close: false, step: "invite", problem: "By invitation." });
    expect(afterEmailSignIn({ ok: false, message: "Not valid.", errorCode: "invite_invalid" }, "invite"))
      .toEqual({ close: false, step: "invite", problem: "Not valid." });
  });

  it("stays on the same step for any other problem", () => {
    expect(afterEmailSignIn({ ok: false, message: "Try again." }, "code"))
      .toEqual({ close: false, step: "code", problem: "Try again." });
  });
});

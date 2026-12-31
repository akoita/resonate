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
  it("offers newcomers the way to create an account from the sign-in window, and back", () => {
    const onIntent = vi.fn();
    const signIn = render({ step: "email", intent: "sign-in", onIntent });
    expect(signIn).toContain("New to Resonate?");
    expect(signIn).toContain(">Create account</button>");
    const create = render({ step: "email", intent: "create", onIntent });
    expect(create).toContain("Already have an account?");
    expect(create).toContain(">Sign in</button>");
    expect(render({ step: "email" })).not.toContain("New to Resonate?");
    expect(render({ step: "code", onIntent })).not.toContain("New to Resonate?");
  });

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
    const html = render({ step: "invite", intent: "create", inviteCode: "ABCD", problem: "Sign-up is by invitation." });
    expect(html).toContain("Your email is confirmed.");
    expect(html).toContain("Invitation code");
    expect(html).toContain("Create account");
    expect(html).toContain("Sign-up is by invitation.");
  });

  it("tells a sign-in with an unknown address that no account uses it, and offers the passkey", () => {
    const html = render({ step: "invite", intent: "sign-in", onPasskey: () => {} });
    expect(html).toContain("no Resonate account signs in with this address yet");
    expect(html).toContain("Sign in with your passkey");
    expect(html).toContain("Invitation code");
  });

  it("announces a new code in the status line", () => {
    expect(render({ step: "code", resent: true })).toMatch(/role="status">We sent a new code\.</);
  });
});

describe("EmailSignInView passkey choice", () => {
  it("offers a passkey only on request, under the email form, with what to do when it is lost", () => {
    const html = render({ step: "email", onPasskey: vi.fn() });
    expect(html.indexOf("Send code")).toBeLessThan(html.indexOf("Sign in with a passkey"));
    expect(html).toContain("Lost your passkey or device?");
    expect(html).toContain("Use your email address above");
    expect(html).toContain('href="/help/sign-in-and-lost-device#lost-device"');
    expect(render({ step: "email" })).not.toContain("passkey");
  });

  it("offers no passkey for a new account: email comes first", () => {
    const html = render({ step: "email", intent: "create", onPasskey: vi.fn() });
    expect(html).not.toContain("passkey");
    expect(html).toContain("Email address");
  });

  it("drops the passkey choice once the code is on its way", () => {
    expect(render({ step: "code", onPasskey: vi.fn() })).not.toContain("with a passkey");
  });
});

describe("EmailSignInView waiting list", () => {
  it("points a person without a code to the waiting list, before and after the email step", () => {
    expect(render({ step: "email", intent: "create", onWaitlist: vi.fn() })).toContain("Join the waiting list");
    expect(render({ step: "invite", onWaitlist: vi.fn() })).toContain("Join the waiting list");
    expect(render({ step: "email", intent: "sign-in", onWaitlist: vi.fn() })).not.toContain("waiting list");
    expect(render({ step: "invite" })).not.toContain("waiting list");
  });
});

describe("afterEmailSignIn", () => {
  it("closes when the person is signed in", () => {
    expect(afterEmailSignIn({ ok: true }, "code")).toEqual({ close: true });
  });

  it("moves to the invitation step when a new account needs a code", () => {
    expect(afterEmailSignIn({ ok: false, message: "By invitation.", errorCode: "invite_required" }, "code"))
      .toEqual({ close: false, step: "invite", problem: "" });
    // A refused code on the invitation step itself is a problem to show.
    expect(afterEmailSignIn({ ok: false, message: "By invitation.", errorCode: "invite_required" }, "invite"))
      .toEqual({ close: false, step: "invite", problem: "By invitation." });
    expect(afterEmailSignIn({ ok: false, message: "Not valid.", errorCode: "invite_invalid" }, "invite"))
      .toEqual({ close: false, step: "invite", problem: "Not valid." });
  });

  it("stays on the same step for any other problem", () => {
    expect(afterEmailSignIn({ ok: false, message: "Try again." }, "code"))
      .toEqual({ close: false, step: "code", problem: "Try again." });
  });
});

describe("EmailSignInView remembered account", () => {
  const passkey = { kind: "passkey" as const, address: "0x1234567890abcdef1234567890abcdef12345678", label: "0x1234…5678" };
  const email = { kind: "email" as const, email: "kira@example.org", label: "k•••@example.org" };

  it("offers the last account first and keeps every other way in", () => {
    const html = render({ remembered: passkey, onContinue: () => {}, onForget: () => {}, onPasskey: () => {} });
    expect(html).toContain("Continue with your passkey");
    expect(html).toContain("Account 0x1234…5678");
    expect(html).toContain("Use another account");
    expect(html).toContain("Email address");
    expect(html).toContain("Sign in with another passkey");
    expect(html).toContain("Forget this account on this browser");
    expect(html.indexOf("Continue with")).toBeLessThan(html.indexOf("Email address"));
  });

  it("offers a remembered email masked, and still the passkey choice", () => {
    const html = render({ remembered: email, onContinue: () => {}, onPasskey: () => {} });
    expect(html).toContain("Continue as k•••@example.org");
    expect(html).not.toContain("kira@example.org");
    expect(html).toContain("Sign in with a passkey");
  });

  it("offers nothing remembered when creating an account or when the browser knows none", () => {
    expect(render({ intent: "create", remembered: passkey, onContinue: () => {} })).not.toContain("Continue with your passkey");
    expect(render({ remembered: null, onContinue: () => {} })).not.toContain("Continue as");
  });
});

describe("EmailSignInView with Google (#2876)", () => {
  it("offers Google first, above the email form, only when it is on", () => {
    const html = render({ onGoogle: vi.fn() });
    expect(html).toContain("Continue with Google");
    expect(html.indexOf("Continue with Google")).toBeLessThan(html.indexOf("Send code"));
    expect(html).toContain("or use your email");
    expect(render({})).not.toContain("Continue with Google");
  });

  it("waits for the Google window with a way to cancel", () => {
    const html = render({ step: "google", onGoogle: vi.fn(), onCancelGoogle: vi.fn() });
    expect(html).toContain("Finish signing in in the Google window");
    expect(html).toContain("Cancel");
    expect(html).not.toContain("Send code");
  });

  it("words the invitation step for a Google account", () => {
    expect(render({ step: "invite", via: "google" })).toContain("Your Google account is confirmed, but no Resonate account signs in with it yet.");
    expect(render({ step: "invite", via: "google", intent: "create" })).toContain("Your Google account is confirmed. Resonate is open by invitation");
  });

  it("offers a remembered Google account only where Google is on", () => {
    const remembered = { kind: "google" as const, label: "Google" };
    const on = render({ remembered, onContinue: vi.fn(), onGoogle: vi.fn() });
    expect(on).toContain("Last time on this browser");
    expect(on).toContain("A Google window opens");
    expect(render({ remembered, onContinue: vi.fn() })).not.toContain("Last time on this browser");
  });

  it("moves a Google sign-in that needs an invitation to the invitation step", () => {
    expect(afterEmailSignIn({ ok: false, message: "x", errorCode: "invite_required" }, "google")).toEqual({ close: false, step: "invite", problem: "" });
  });
});

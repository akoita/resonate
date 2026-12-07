/**
 * #2877: every state of Settings → Sign-in methods, rendered statically (the
 * unit suite has no DOM).
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SignInMethodsView, formatSignInDate, type SignInMethodsLoad } from "./SignInMethodsPanel";

function render(load: SignInMethodsLoad) {
  return renderToStaticMarkup(<SignInMethodsView load={load} onRetry={vi.fn()} onOpenEmail={vi.fn()} />);
}

const PASSKEY = { id: "pk-1", addedAt: "2026-11-02T10:00:00.000Z", lastUsedAt: "2026-12-05T21:40:00.000Z" };

describe("SignInMethodsView", () => {
  it("shows a loading state, then an error with a retry", () => {
    expect(render({ status: "loading" })).toContain("Loading your sign-in methods");
    const error = render({ status: "error" });
    expect(error).toContain('role="alert"');
    expect(error).toContain("Try again");
  });

  it("lists the passkey with when it was added and last used", () => {
    const html = render({ status: "ready", methods: { passkeys: [PASSKEY] } });
    expect(html).toContain("Passkey");
    expect(html).not.toContain("Passkey 1");
    expect(html).toContain(`Added ${formatSignInDate(PASSKEY.addedAt)}`);
    expect(html).toContain(`Last sign-in ${formatSignInDate(PASSKEY.lastUsedAt, true)}`);
  });

  it("numbers passkeys when there are several", () => {
    const html = render({ status: "ready", methods: { passkeys: [PASSKEY, { ...PASSKEY, id: "pk-2" }] } });
    expect(html).toContain("Passkey 1");
    expect(html).toContain("Passkey 2");
  });

  it("says plainly that a lost passkey cannot be recovered and that email is not a sign-in", () => {
    const html = render({ status: "ready", methods: { passkeys: [PASSKEY] } });
    expect(html).toContain("cannot be recovered");
    expect(html).toContain("not a way to sign in");
    expect(html).toContain("Manage email notices");
  });

  it("explains an account with no recorded passkey", () => {
    const html = render({ status: "ready", methods: { passkeys: [] } });
    expect(html).toContain("No passkey is recorded");
    expect(html).toContain('data-state="none"');
  });

  it("ignores a date it cannot read", () => {
    expect(formatSignInDate("not a date")).toBeNull();
  });

  it("lists an added email, drops the single-method warning and the add block (#2877)", () => {
    const methods = { passkeys: [PASSKEY], emails: [{ id: "em-1", addedAt: "2026-12-07T03:00:00.000Z" }] };
    const html = renderToStaticMarkup(
      <SignInMethodsView load={{ status: "ready", methods }} onRetry={vi.fn()} onOpenEmail={vi.fn()} addEmail={<p>ADD BLOCK</p>} />,
    );
    expect(html).toContain("Email code");
    expect(html).toContain("You have two ways in");
    expect(html).not.toContain("cannot be recovered");
    expect(html).not.toContain("ADD BLOCK");
  });

  it("offers to add an email while the passkey is the only method", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsView load={{ status: "ready", methods: { passkeys: [PASSKEY] } }} onRetry={vi.fn()} onOpenEmail={vi.fn()} addEmail={<p>ADD BLOCK</p>} />,
    );
    expect(html).toContain("ADD BLOCK");
    expect(html).toContain("cannot be recovered");
  });
});

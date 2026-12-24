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

  it("explains an account with no recorded passkey, without warning about a passkey it does not have", () => {
    const html = render({ status: "ready", methods: { passkeys: [] } });
    expect(html).toContain("No passkey is recorded");
    expect(html).toContain('data-state="none"');
    expect(html).not.toContain("Your passkey is the only way");
  });

  it("describes an account opened with an emailed code as what it is (#2876)", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsView
        load={{ status: "ready", methods: { passkeys: [] } }}
        onRetry={vi.fn()}
        onOpenEmail={vi.fn()}
        emailAccount={{ label: "k•••@example.org" }}
        addEmail={<p>ADD BLOCK</p>}
      />,
    );
    expect(html).toContain('data-state="email"');
    expect(html).toContain("Email code");
    expect(html).toContain("Sent to k•••@example.org");
    expect(html).toContain("Whoever can read that mailbox can sign in");
    expect(html).not.toContain("passkey is the only way");
    expect(html).not.toContain("No passkey is recorded");
    expect(html).not.toContain("not a way to sign in");
    expect(html).not.toContain("ADD BLOCK");
    const unknown = renderToStaticMarkup(
      <SignInMethodsView load={{ status: "ready", methods: { passkeys: [] } }} onRetry={vi.fn()} onOpenEmail={vi.fn()} emailAccount={{ label: null }} />,
    );
    expect(unknown).toContain("Sent to the address you signed up with");
  });

  it("describes an account opened with Google as what it is (#2876)", () => {
    const html = renderToStaticMarkup(
      <SignInMethodsView
        load={{ status: "ready", methods: { passkeys: [] } }}
        onRetry={vi.fn()}
        onOpenEmail={vi.fn()}
        emailAccount={{ label: null, google: true }}
      />,
    );
    expect(html).toContain("The Google account you signed up with");
    expect(html).toContain("You sign in with your Google account");
    expect(html).toContain("Whoever can sign in to that Google account");
    expect(html).not.toContain("Email code");
    expect(html).not.toContain("6-digit code");
  });

  it("keeps the passkey view for a passkey account even when this session used the emailed code", () => {
    const methods = { passkeys: [PASSKEY], emails: [{ id: "em-1", addedAt: "2026-12-07T03:00:00.000Z" }] };
    const html = renderToStaticMarkup(
      <SignInMethodsView load={{ status: "ready", methods }} onRetry={vi.fn()} onOpenEmail={vi.fn()} emailAccount={{ label: null }} />,
    );
    expect(html).toContain('data-state="passkey"');
    expect(html).toContain("You have two ways in");
  });

  it("offers a passkey to an email account, and lists it once added (#2877)", () => {
    const base = { onRetry: vi.fn(), onOpenEmail: vi.fn(), addPasskey: <p>PASSKEY BLOCK</p> };
    const alone = renderToStaticMarkup(
      <SignInMethodsView {...base} load={{ status: "ready", methods: { passkeys: [] } }} emailAccount={{ label: null }} />,
    );
    expect(alone).toContain("PASSKEY BLOCK");
    expect(alone).toContain("you lose the way into this account");

    const added = { id: "ap-1", addedAt: "2026-12-11T22:00:00.000Z" };
    const both = renderToStaticMarkup(
      <SignInMethodsView {...base} load={{ status: "ready", methods: { passkeys: [], addedPasskeys: [added] } }} emailAccount={{ label: "k•••@example.org" }} />,
    );
    expect(both).toContain('data-state="email-passkey"');
    expect(both).toContain(`Added ${formatSignInDate(added.addedAt)}`);
    expect(both).toContain("You have two ways in");
    expect(both).not.toContain("you lose the way into this account");
    expect(both).not.toContain("sign in with your email code first");
  });

  it("keeps the email account view when the session was opened with the added passkey", () => {
    const methods = { passkeys: [], addedPasskeys: [{ id: "ap-1", addedAt: "2026-12-11T22:00:00.000Z" }] };
    const html = renderToStaticMarkup(
      <SignInMethodsView load={{ status: "ready", methods }} onRetry={vi.fn()} onOpenEmail={vi.fn()} />,
    );
    expect(html).toContain('data-state="email-passkey"');
    expect(html).toContain("Email code");
    expect(html).toContain("Sent to the address you signed up with");
    expect(html).toContain("sign in with your email code first");
    expect(html).not.toContain("No passkey is recorded");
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

  it("offers to replace or remove the added email, and only that block (#2877)", () => {
    const methods = { passkeys: [PASSKEY], emails: [{ id: "em-1", addedAt: "2026-12-07T03:00:00.000Z" }] };
    const html = renderToStaticMarkup(
      <SignInMethodsView
        load={{ status: "ready", methods }}
        onRetry={vi.fn()}
        onOpenEmail={vi.fn()}
        addEmail={<p>ADD BLOCK</p>}
        manageEmail={<p>MANAGE BLOCK</p>}
      />,
    );
    expect(html).toContain("MANAGE BLOCK");
    expect(html).not.toContain("ADD BLOCK");
    expect(html).not.toContain("sign in with your passkey first");
    // Nothing to manage while no email is added.
    const none = renderToStaticMarkup(
      <SignInMethodsView
        load={{ status: "ready", methods: { passkeys: [PASSKEY] } }}
        onRetry={vi.fn()}
        onOpenEmail={vi.fn()}
        manageEmail={<p>MANAGE BLOCK</p>}
      />,
    );
    expect(none).not.toContain("MANAGE BLOCK");
  });

  it("asks a session opened with the emailed code to use the passkey to change the email", () => {
    const methods = { passkeys: [PASSKEY], emails: [{ id: "em-1", addedAt: "2026-12-07T03:00:00.000Z" }] };
    const html = renderToStaticMarkup(
      <SignInMethodsView load={{ status: "ready", methods }} onRetry={vi.fn()} onOpenEmail={vi.fn()} emailAccount={{ label: null }} />,
    );
    expect(html).toContain("To change or remove the email, sign in with your passkey first.");
  });
});

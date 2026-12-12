/** #2877: each step of "Add a passkey", rendered statically (the unit suite has no DOM). */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/useContracts", () => ({ sendContractTransaction: vi.fn() }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({}) }));
vi.mock("../auth/ZeroDevProviderClient", () => ({ useZeroDev: () => ({}) }));

import { AddPasskeySignInView, type AddPasskeySignInViewProps } from "./AddPasskeySignIn";

function render(overrides: Partial<AddPasskeySignInViewProps>) {
  const props: AddPasskeySignInViewProps = {
    hasPasskey: false,
    step: "idle",
    problem: null,
    onAdd: vi.fn(),
    onRemove: vi.fn(),
    ...overrides,
  };
  return renderToStaticMarkup(<AddPasskeySignInView {...props} />);
}

describe("AddPasskeySignInView", () => {
  it("offers a passkey and says what it is for", () => {
    const html = render({});
    expect(html).toContain("Add a passkey");
    expect(html).toContain("lose access to your");
    expect(html).not.toContain("Remove the passkey");
  });

  it("tells the person what happens while it is added, and cannot be pressed twice", () => {
    const html = render({ step: "working" });
    expect(html).toContain("Adding…");
    expect(html).toContain("disabled");
    expect(html).toContain('role="status"');
    expect(html).toContain("once more to confirm it works");
    expect(html).toContain("Keep this page open");
  });

  it("says how to use the passkey once added, without offering another", () => {
    const html = render({ step: "done" });
    expect(html).toContain("Sign in with a passkey");
    expect(html).not.toContain(">Add a passkey<");
  });

  it("offers removal only when the account has a passkey", () => {
    const html = render({ hasPasskey: true });
    expect(html).toContain("Remove the passkey");
    expect(html).not.toContain(">Add a passkey<");
    expect(render({ hasPasskey: true, step: "removing" })).toContain("Removing…");
  });

  it("confirms the removal and offers a new passkey again", () => {
    const html = render({ hasPasskey: false, step: "removed" });
    expect(html).toContain("no longer opens this account");
    expect(html).toContain("Add a passkey");
  });

  it("shows a problem as an alert", () => {
    const html = render({ problem: "That passkey already opens another Resonate account, so it cannot be added here." });
    expect(html).toContain('role="alert"');
    expect(html).toContain("already opens another");
  });
});

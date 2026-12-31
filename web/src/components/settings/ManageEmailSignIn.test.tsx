/** #2877: each step of replacing or removing the email sign-in, rendered statically (the unit suite has no DOM). */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/useContracts", () => ({ sendContractTransaction: vi.fn() }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({}) }));
vi.mock("../auth/ZeroDevProviderClient", () => ({ useZeroDev: () => ({}) }));

import { ManageEmailSignInView, type ManageEmailSignInViewProps } from "./ManageEmailSignIn";

function render(overrides: Partial<ManageEmailSignInViewProps>) {
  const props: ManageEmailSignInViewProps = {
    step: "idle",
    intent: null,
    problem: null,
    canReplace: true,
    onReplace: vi.fn(),
    onRemove: vi.fn(),
    ...overrides,
  };
  return renderToStaticMarkup(<ManageEmailSignInView {...props} />);
}

describe("ManageEmailSignInView", () => {
  it("offers another email and removal", () => {
    const html = render({});
    expect(html).toContain("Use another email");
    expect(html).toContain("Remove email sign-in");
  });

  it("offers only removal while a new email cannot be added", () => {
    const html = render({ canReplace: false });
    expect(html).not.toContain("Use another email");
    expect(html).toContain("Remove email sign-in");
  });

  it("says the passkey approves and to wait, on the button that was chosen", () => {
    const replacing = render({ step: "removing", intent: "replace" });
    expect(replacing).toContain("Removing the old email");
    expect(replacing).toContain("Approve with your passkey");
    expect(replacing).toContain("disabled");
    expect(render({ step: "removing", intent: "remove" })).toContain("Removing…");
  });

  it("confirms the removal and that the passkey is the only way in", () => {
    const html = render({ step: "removed", intent: "remove" });
    expect(html).toContain("no longer opens this account");
    expect(html).not.toContain("Remove email sign-in");
  });

  it("shows a problem as an alert", () => {
    expect(render({ problem: "The removal has not reached the account yet." })).toContain('role="alert"');
  });
});

/** #2877: each step of "Add email sign-in", rendered statically (the unit suite has no DOM). */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/useContracts", () => ({ sendContractTransaction: vi.fn() }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({}) }));
vi.mock("../auth/ZeroDevProviderClient", () => ({ useZeroDev: () => ({}) }));

import { AddEmailSignInView, type AddEmailSignInViewProps } from "./AddEmailSignIn";

function render(overrides: Partial<AddEmailSignInViewProps>) {
  const props: AddEmailSignInViewProps = {
    ids: "t",
    step: "idle",
    email: "",
    code: "",
    sentTo: "ada@example.org",
    busy: false,
    problem: null,
    onStart: vi.fn(),
    onCancel: vi.fn(),
    onEmail: vi.fn(),
    onCode: vi.fn(),
    onSendCode: vi.fn(),
    onCheckCode: vi.fn(),
    ...overrides,
  };
  return renderToStaticMarkup(<AddEmailSignInView {...props} />);
}

describe("AddEmailSignInView", () => {
  it("starts with why and one button", () => {
    const html = render({});
    expect(html).toContain("Add email sign-in");
    expect(html).toContain("If you lose your passkey");
  });

  it("asks for the address, then the code, and says the passkey approves once", () => {
    expect(render({ step: "email" })).toContain("Email address");
    const code = render({ step: "code" });
    expect(code).toContain("ada@example.org");
    expect(code).toContain("ask for your passkey once");
    expect(code).toContain('autoComplete="one-time-code"');
  });

  it("tells the person to approve and wait, then confirms", () => {
    expect(render({ step: "approving" })).toContain("Approve with your passkey");
    expect(render({ step: "done" })).toContain("now signs in to this account too");
  });

  it("shows a problem as an alert", () => {
    expect(render({ step: "email", problem: "This email address already signs in to another Resonate account." }))
      .toContain('role="alert"');
  });
});

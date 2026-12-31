import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { token: null as string | null, sessionChecked: true, login: vi.fn() };
const addToast = vi.fn();
vi.mock("./AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("../ui/Toast", () => ({ useToast: () => ({ addToast }) }));

import { useRequireSignIn } from "./useRequireSignIn";

function Probe() {
  return <>{String(useRequireSignIn()("library"))}</>;
}
const ask = () => renderToStaticMarkup(<Probe />) === "true";

describe("useRequireSignIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.token = null;
    auth.sessionChecked = true;
  });

  it("stops a signed-out person, says why and opens sign-in", () => {
    expect(ask()).toBe(false);
    expect(auth.login).toHaveBeenCalledOnce();
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: "needsAccount.library" }),
    );
  });

  it("lets a signed-in person go on", () => {
    auth.token = "token";
    expect(ask()).toBe(true);
    expect(auth.login).not.toHaveBeenCalled();
  });

  it("does not ask while the stored session is still being read", () => {
    auth.sessionChecked = false;
    expect(ask()).toBe(true);
    expect(auth.login).not.toHaveBeenCalled();
  });
});

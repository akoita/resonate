/** #2863: only admins and operators trigger the request; others see access denied. */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ value: { token: "token", role: "admin" as string | null, signMessage: vi.fn() } }));
vi.mock("../../../components/auth/AuthProvider", () => ({ useAuth: () => auth.value }));
vi.mock("../../../components/auth/AuthGate", () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
const api = vi.hoisted(() => ({ getAdminAssistants: vi.fn(() => new Promise(() => {})) }));
vi.mock("../../../lib/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../../lib/api")>()), ...api }));

import AdminAssistantsPage from "./page";

beforeEach(() => {
  auth.value = { token: "token", role: "admin", signMessage: vi.fn() };
});

describe("/admin/assistants page", () => {
  it.each(["admin", "operator"])("lets an %s in", (role) => {
    auth.value = { ...auth.value, role };
    expect(renderToStaticMarkup(<AdminAssistantsPage />)).toContain("Loading assistants");
  });

  it("shows access denied to everyone else", () => {
    for (const role of ["agent", "artist", null]) {
      auth.value = { ...auth.value, role };
      expect(renderToStaticMarkup(<AdminAssistantsPage />)).toContain("Admins and operators only");
    }
  });
});

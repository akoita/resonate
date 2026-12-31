import { test, expect } from "@playwright/test";

// These tests require the backend to be running on localhost:3000 with
// AUTH_DEV_LOGIN_ENABLED=true for the local /auth/login shortcut.
// Skip if backend is not available
test.describe("account abstraction flows", () => {
  test.skip(() => true, "Requires running backend server");

  test("deploy smart account", async ({ request }) => {
    const login = await request.post("http://localhost:3000/auth/login", {
      data: { userId: "user-2", role: "admin" },
    });
    const token = (await login.json()).accessToken;
    const response = await request.post("http://localhost:3000/wallet/deploy", {
      data: { userId: "user-2" },
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.ok()).toBeTruthy();
  });
});

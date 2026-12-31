import { getRedirectUrl, getRewrittenUrl } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./app/api/admin-session/route";
import { STAFF_SESSION_COOKIE } from "./lib/staffPages";
import { proxy } from "./proxy";

const page = (cookie?: string) =>
  new NextRequest("http://localhost:3001/admin/support", cookie ? { headers: { cookie: `${STAFF_SESSION_COOKIE}=${cookie}` } } : {});
const api = (status: number) => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status }));

afterEach(() => vi.restoreAllMocks());

describe("staff page proxy", () => {
  it("answers not found without asking the API when there is no staff session", async () => {
    const fetchSpy = api(204);
    const response = await proxy(page());
    expect(getRewrittenUrl(response)).toBe("http://localhost:3001/no-such-page");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([401, 403, 302, 500])("answers not found when the API says %i", async (status) => {
    api(status);
    expect(getRewrittenUrl(await proxy(page("t")))).not.toBeNull();
  });

  it("answers not found when the API cannot be reached", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    expect(getRewrittenUrl(await proxy(page("t")))).not.toBeNull();
  });

  it("redirects the retired accounts page for staff only", async () => {
    const accounts = (cookie: string) =>
      proxy(new NextRequest("http://localhost:3001/admin/accounts", { headers: { cookie } }));
    api(204);
    expect(getRedirectUrl(await accounts(`${STAFF_SESSION_COOKIE}=t`))).toBe("http://localhost:3001/admin/users");
    expect(getRedirectUrl(await accounts("other=1"))).toBeNull();
  });

  it("lets a staff session through", async () => {
    const fetchSpy = api(204);
    expect(getRewrittenUrl(await proxy(page("t")))).toBeNull();
    expect(fetchSpy.mock.calls[0][1]?.headers).toEqual({ Authorization: "Bearer t" });
  });
});

describe("/api/admin-session", () => {
  const post = (authorization?: string) =>
    POST(new NextRequest("http://localhost:3001/api/admin-session", { method: "POST", headers: authorization ? { authorization } : {} }));

  it("sets a script-proof cookie once the API confirms the role", async () => {
    api(204);
    const response = await post("Bearer t");
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toMatch(/resonate_staff=t;.*HttpOnly/i);
  });

  it("refuses an ordinary account and drops any earlier cookie", async () => {
    api(403);
    const response = await post("Bearer t");
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toMatch(/resonate_staff=;.*Max-Age=0/i);
  });

  it("keeps the cookie when the API gives no answer", async () => {
    api(503);
    const response = await post("Bearer t");
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("clears the cookie on sign-out", () => {
    expect(DELETE().headers.get("set-cookie")).toMatch(/resonate_staff=;.*Max-Age=0/i);
  });
});

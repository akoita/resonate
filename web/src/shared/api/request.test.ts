import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, createApiRequest, formatApiErrorMessage, isApiStatusError } from "./request";

function respond(status: number, body: string, statusText = "") {
  return vi.fn().mockResolvedValue(new Response(status === 204 ? null : body, { status, statusText }));
}

describe("createApiRequest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("calls the configured origin with JSON and bearer headers", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchMock = respond(200, '{"ok":true}');
    vi.stubGlobal("fetch", fetchMock);
    const request = createApiRequest({ baseUrl: "https://api.example" });

    await expect(request<{ ok: boolean }>("/things", { method: "POST", body: "{}" }, "tok")).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.example/things");
    const headers = init.headers as Headers;
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("Authorization")).toBe("Bearer tok");
  });

  it("sends the session token on calls made without one, without signing out on 401 (#2836)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = respond(401, "");
    vi.stubGlobal("fetch", fetchMock);
    const onUnauthorized = vi.fn();
    const request = createApiRequest({ baseUrl: "", onUnauthorized, ambientToken: () => "stored" });

    await expect(request("/catalog/published")).rejects.toBeInstanceOf(ApiRequestError);
    expect((fetchMock.mock.calls[0][1].headers as Headers).get("Authorization")).toBe("Bearer stored");
    expect(onUnauthorized).not.toHaveBeenCalled();

    await expect(request("/me", {}, "explicit")).rejects.toBeInstanceOf(ApiRequestError);
    expect((fetchMock.mock.calls[1][1].headers as Headers).get("Authorization")).toBe("Bearer explicit");
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("sends no token when there is no session", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchMock = respond(200, "{}");
    vi.stubGlobal("fetch", fetchMock);
    await createApiRequest({ baseUrl: "", ambientToken: () => null })("/catalog/published");
    expect((fetchMock.mock.calls[0][1].headers as Headers).has("Authorization")).toBe(false);
  });

  it("leaves the content type to fetch for form uploads", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchMock = respond(200, "");
    vi.stubGlobal("fetch", fetchMock);
    await createApiRequest({ baseUrl: "" })("/upload", { method: "POST", body: new FormData() });
    expect((fetchMock.mock.calls[0][1].headers as Headers).has("Content-Type")).toBe(false);
  });

  it("resolves empty and no-content answers to null, and non-JSON to text", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const request = createApiRequest({ baseUrl: "" });
    vi.stubGlobal("fetch", respond(204, ""));
    await expect(request("/a")).resolves.toBeNull();
    vi.stubGlobal("fetch", respond(200, ""));
    await expect(request("/b")).resolves.toBeNull();
    vi.stubGlobal("fetch", respond(200, "plain"));
    await expect(request("/c")).resolves.toBe("plain");
  });

  it("throws ApiRequestError and reports a 401 only for signed-in requests", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onUnauthorized = vi.fn();
    const request = createApiRequest({ baseUrl: "", onUnauthorized });

    vi.stubGlobal("fetch", respond(401, '{"message":"expired"}', "Unauthorized"));
    const error = await request("/me", {}, "tok").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ status: 401, message: "API 401: expired", details: { message: "expired" } });
    expect(onUnauthorized).toHaveBeenCalledOnce();

    vi.stubGlobal("fetch", respond(401, "", "Unauthorized"));
    await expect(request("/public")).rejects.toThrow("API 401: Unauthorized");
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("stays quiet for silenced status codes", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", respond(404, "missing"));
    await expect(createApiRequest({ baseUrl: "" })("/x", { silentErrorCodes: [404] })).rejects.toThrow("API 404: missing");
    expect(errorLog).not.toHaveBeenCalled();
  });
});

describe("error wording", () => {
  it("words rate limits, account restrictions and server messages", () => {
    expect(formatApiErrorMessage(429, "Too Many Requests", "")).toMatch(/a bit too quickly/);
    expect(formatApiErrorMessage(403, "Forbidden", '{"code":"account_closed"}')).toMatch(/^This account has been closed/);
    expect(formatApiErrorMessage(400, "Bad Request", '{"message":["a","b"]}')).toBe("API 400: a, b");
    expect(formatApiErrorMessage(500, "Server Error", "")).toBe("API 500: Server Error");
  });

  it("matches errors by status prefix", () => {
    expect(isApiStatusError(new Error("API 404: gone"), [401, 404])).toBe(true);
    expect(isApiStatusError(new Error("API 500: no"), [404])).toBe(false);
    expect(isApiStatusError("API 404", [404])).toBe(false);
  });
});

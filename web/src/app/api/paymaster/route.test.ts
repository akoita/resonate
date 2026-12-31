import { afterEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { POST } from "./route";

function request(body: string): NextRequest {
  return new Request("http://app.test/api/paymaster", { method: "POST", body }) as unknown as NextRequest;
}

const sponsoringRequest = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "zd_sponsorUserOperation", params: [{}] });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("paymaster proxy", () => {
  it("answers 503 when no paymaster is configured, without calling anything", async () => {
    vi.stubEnv("AA_PAYMASTER", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request(sponsoringRequest));

    expect(response.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards a sponsoring request to the paymaster and returns its answer", async () => {
    vi.stubEnv("AA_PAYMASTER", "https://paymaster.example/rpc");
    const fetchMock = vi.fn(async () => new Response('{"jsonrpc":"2.0","id":1,"result":{}}', {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request(sponsoringRequest));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect(fetchMock).toHaveBeenCalledWith("https://paymaster.example/rpc", expect.objectContaining({
      method: "POST",
      body: sponsoringRequest,
    }));
  });

  it("forwards only the method it checked when the text names two", async () => {
    vi.stubEnv("AA_PAYMASTER", "https://paymaster.example/rpc");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await POST(request('{"method":"eth_sendUserOperation","id":1,"method":"zd_sponsorUserOperation"}'));

    const forwarded = (fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body;
    expect(forwarded).toBe('{"method":"zd_sponsorUserOperation","id":1}');
  });

  it.each([
    ["another method", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendUserOperation", params: [] })],
    ["a batch", JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "zd_sponsorUserOperation", params: [] }])],
    ["no method", JSON.stringify({ jsonrpc: "2.0", id: 1 })],
    ["text that is not JSON", "hello"],
  ])("refuses %s", async (_name, body) => {
    vi.stubEnv("AA_PAYMASTER", "https://paymaster.example/rpc");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request(body));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a request that is too large", async () => {
    vi.stubEnv("AA_PAYMASTER", "https://paymaster.example/rpc");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request("x".repeat(300 * 1024)));

    expect(response.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 502 when the paymaster cannot be reached, and keeps its address out of the log", async () => {
    vi.stubEnv("AA_PAYMASTER", "https://paymaster.example/rpc?key=hidden");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("connect failed"); }));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await POST(request(sponsoringRequest));

    expect(response.status).toBe(502);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("paymaster.example");
    logged.mockRestore();
  });
});

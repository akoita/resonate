import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const answers = (...statuses: number[]) => {
  const fetchMock = vi.fn(async () => new Response(null, { status: statuses.shift() ?? 204 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
const methods = (fetchMock: ReturnType<typeof answers>) =>
  (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>).map(([, init]) => init.method);

describe("staff session", () => {
  let session: typeof import("./staffSession");
  beforeEach(async () => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    vi.resetModules();
    session = await import("./staffSession");
  });

  it("asks once per token, and again after an outage", async () => {
    const fetchMock = answers(503, 204);
    expect(await session.openStaffSession("t")).toBe("unavailable");
    expect(await session.openStaffSession("t")).toBe("open");
    expect(await session.openStaffSession("t")).toBe("open");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("sends nothing for a browser that never had a staff session", async () => {
    const fetchMock = answers();
    await session.closeStaffSession();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("finishes a failed sign-out on the next visit", async () => {
    const fetchMock = answers(204, 500, 204);
    await session.openStaffSession("t");
    await session.closeStaffSession();
    await session.closeStaffSession();
    await session.closeStaffSession();
    expect(methods(fetchMock)).toEqual(["POST", "DELETE", "DELETE"]);
  });

  it("closes after an open that is still on its way", async () => {
    const fetchMock = answers(204, 204);
    void session.openStaffSession("t");
    await session.closeStaffSession();
    expect(methods(fetchMock)).toEqual(["POST", "DELETE"]);
  });
});

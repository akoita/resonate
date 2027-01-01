import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "../app/release/[id]/cover/[version]/[width]/route";

let png: Buffer<ArrayBuffer>;
beforeAll(async () => {
  png = Buffer.from(await sharp({ create: { width: 800, height: 800, channels: 3, background: "#a33" } }).png().toBuffer());
});
afterEach(() => vi.unstubAllGlobals());

const cover = (etag: string) => new Response(png, { headers: { "Content-Type": "image/png", ETag: etag } });
const ask = (id: string, { version = "v1", width = "96", etag }: { version?: string; width?: string; etag?: string } = {}) =>
  GET(new Request("http://localhost/x", { headers: etag ? { "If-None-Match": etag } : {} }), {
    params: Promise.resolve({ id, version, width }),
  });
function api(...answers: Array<() => Response>) {
  const fetchMock = vi.fn(async () => answers.shift()!());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock as unknown as ReturnType<typeof vi.fn>;
}

describe("a release's resized cover", () => {
  it("is as wide as asked, and is not resized or downloaded again while it has not changed", async () => {
    const fetchMock = api(() => cover('"a"'), () => new Response(null, { status: 304 }));
    const first = await ask("one");
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("no-cache");
    expect((await sharp(Buffer.from(await first.arrayBuffer())).metadata()).width).toBe(96);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/catalog\/releases\/one\/artwork\/v1$/);

    const again = await ask("one", { etag: first.headers.get("etag")! });
    expect(again.status).toBe(304);
    expect(fetchMock.mock.calls[1][1].headers).toEqual({ "If-None-Match": '"a"' });
  });

  it("is gone as soon as the release is withdrawn, and new as soon as it is replaced", async () => {
    api(() => cover('"a"'), () => cover('"b"'), () => new Response("no", { status: 404 }));
    const first = (await ask("two", { version: "current" })).headers.get("etag")!;
    const replaced = await ask("two", { version: "current", etag: first });
    expect(replaced.status).toBe(200);
    expect(replaced.headers.get("etag")).not.toBe(first);
    expect((await ask("two", { version: "current", etag: replaced.headers.get("etag")! })).status).toBe(404);
  });

  it("refuses widths, versions and ids it does not know without asking the API", async () => {
    const fetchMock = api();
    for (const [id, options] of [["a", { width: "97" }], ["a", { version: "v0" }], ["../me", {}], ["a?b", {}]] as const) {
      expect((await ask(id, options)).status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses what is not a picture, and says so when the API can't be reached", async () => {
    api(() => new Response("<svg/>", { headers: { "Content-Type": "image/svg+xml" } }), () => new Response("not a png", { headers: { "Content-Type": "image/png" } }), () => { throw new Error("down"); });
    expect((await ask("three")).status).toBe(415);
    expect((await ask("three")).status).toBe(415);
    expect((await ask("three")).status).toBe(502);
  });
});

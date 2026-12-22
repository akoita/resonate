import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "../shared/api/request";
import { postFormWithProgress } from "./uploadWithProgress";

class FakeRequest {
  static last: FakeRequest;
  upload: { onprogress?: (event: unknown) => void; onload?: () => void } = {};
  onload?: () => void;
  onerror?: () => void;
  status = 0;
  statusText = "";
  responseText = "";
  headers: Record<string, string> = {};
  open = vi.fn();
  send = vi.fn();
  constructor() {
    FakeRequest.last = this;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  answer(status: number, text: string) {
    this.status = status;
    this.responseText = text;
    this.onload?.();
  }
}

describe("upload with progress (#3032)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports what was sent and returns the server's answer", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeRequest);
    const sent: number[] = [];
    const body = new FormData();
    const result = postFormWithProgress("https://api.test/up", body, { token: "t", onProgress: (share) => sent.push(share) });
    const request = FakeRequest.last;
    expect(request.open).toHaveBeenCalledWith("POST", "https://api.test/up");
    expect(request.headers.Authorization).toBe("Bearer t");
    expect(request.send).toHaveBeenCalledWith(body);
    request.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
    request.upload.onprogress?.({ lengthComputable: false, loaded: 50, total: 0 });
    request.upload.onload?.();
    request.answer(201, '{"releaseId":"r1"}');
    await expect(result).resolves.toEqual({ releaseId: "r1" });
    expect(sent).toEqual([0.25, 1]);
  });

  it("fails with the same errors as other API calls", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeRequest);
    const onUnauthorized = vi.fn();
    const refused = postFormWithProgress("https://api.test/up", new FormData(), { token: "t", onUnauthorized });
    FakeRequest.last.answer(401, '{"message":"Unauthorized"}');
    await expect(refused).rejects.toMatchObject({ message: "API 401: Unauthorized", status: 401 });
    await expect(refused).rejects.toBeInstanceOf(ApiRequestError);
    expect(onUnauthorized).toHaveBeenCalledOnce();

    const offline = postFormWithProgress("https://api.test/up", new FormData(), { token: "t" });
    FakeRequest.last.onerror?.();
    await expect(offline).rejects.toThrow("Failed to fetch");
  });
});

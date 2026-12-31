import { describe, expect, it } from "vitest";
import { formatRoom } from "./listenerUploadsAdmin";

describe("room used by listeners' own music", () => {
  it("reads as hours and minutes", () => {
    expect(formatRoom(0)).toBe("0 min");
    expect(formatRoom(59 * 60)).toBe("59 min");
    expect(formatRoom(10 * 3600)).toBe("10 h");
    expect(formatRoom(3600 + 30 * 60 + 20)).toBe("1 h 30 min");
  });
});

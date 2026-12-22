import { expect, it } from "vitest";
import { localReturnPath } from "./returnPath";

it("only follows a return address inside the app", () => {
  expect(localReturnPath("/shows/create?x=1#a")).toBe("/shows/create?x=1#a");
  for (const value of [null, "", "https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)"]) {
    expect(localReturnPath(value)).toBeNull();
  }
});

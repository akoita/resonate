import { describe, expect, it } from "vitest";
import { GET } from "../app/i18n/[locale]/[version]/route";
import { CATALOG_GLOBAL, catalogScript, catalogScriptUrl } from "./catalogScript";
import { LOCALES } from "./config";
import fr from "./messages/fr.json";

const ask = (locale: string, version: string) =>
  GET(new Request("http://localhost/"), { params: Promise.resolve({ locale, version }) });

describe("catalog script", () => {
  it("leaves the language's catalog on the window and cannot close its element", () => {
    const { body } = catalogScript("fr");
    const page: Record<string, { locale: string; messages: unknown }> = {};
    new Function("window", body)(page);
    expect(page[CATALOG_GLOBAL]!.locale).toBe("fr");
    expect(page[CATALOG_GLOBAL]!.messages).toEqual(fr);
    expect(body).not.toContain("<");
  });

  it("has an address per language and content", () => {
    expect(new Set(LOCALES.map(catalogScriptUrl)).size).toBe(LOCALES.length);
  });

  it("is kept by the browser only under the address of its own version", async () => {
    const { version } = catalogScript("fr");
    const current = await ask("fr", version);
    expect(current.headers.get("Cache-Control")).toContain("immutable");
    expect(current.headers.get("Content-Type")).toContain("javascript");
    expect((await ask("fr", "0000")).headers.get("Cache-Control")).toBe("no-store");
    expect((await ask("xx", version)).status).toBe(404);
  });
});

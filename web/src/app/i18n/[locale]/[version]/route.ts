import { catalogScript } from "../../../../i18n/catalogScript";
import { isLocale } from "../../../../i18n/config";

/**
 * One language's catalog as a script; see `src/i18n/catalogScript.ts`. While a
 * new version rolls out, a page can ask an instance that holds other text: it
 * gets that instance's text, but may not keep it under this address.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ locale: string; version: string }> }) {
  const { locale, version } = await params;
  if (!isLocale(locale)) return new Response("Not found", { status: 404 });
  const script = catalogScript(locale);
  return new Response(script.body, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": script.version === version ? "public, max-age=31536000, immutable" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

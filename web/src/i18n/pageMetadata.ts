import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { privateMetadata } from "../lib/seo";
import type { MessageKey } from "./translator";

/**
 * The browser tab title of a private page, in the reader's language (#838).
 * A layout exports the result as `generateMetadata`; everything else is the
 * shared noindex policy of `privateMetadata`.
 */
export function privatePageMetadata(title: MessageKey<"PageTitles">) {
  return async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("PageTitles");
    return privateMetadata({ title: t(title) });
  };
}

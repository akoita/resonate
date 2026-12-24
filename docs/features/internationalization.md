---
title: "Internationalization (i18n)"
status: partial
owner: "@akoita"
issues: [838, 2935, 2936, 2937]
---

# Internationalization (i18n)

## Goal

Let the web app speak more than English without rewriting every page later.
Text moves into per-locale message catalogs, formatting follows the locale,
and the layout is ready for right-to-left languages.

Revenue line (ADR-BM-6): vision-neutral infrastructure. No money, payouts or
prices change.

## Status

| Phase | What | Status | Tracking |
| --- | --- | --- | --- |
| 1. Foundation | Library, config, English catalog, typed keys, `lang`/`dir`, guard tests; sidebar and top bar migrated | `implemented` | [#838](https://github.com/akoita/resonate/issues/838) |
| 2. Language choice | Done: pilot French (France) catalog `fr.json`, locale from the saved choice (cookie), then `Accept-Language`, then English; switch in Settings → Language and in the page footer. Left: French for screens not yet on the catalog (phase 5), a French User Guide | `partial` | [#2935](https://github.com/akoita/resonate/issues/2935) |
| 3. Formatting | Done: UTC time zone in the request config, `src/i18n/format.ts` (numbers, prices, dates), listener and artist screens off hard-coded `en-US` (Shows money and backer counts, crate watch, Sonic Radar journal, AI DJ history, community profile, artist claim counter), plurals as ICU messages. Left: files on the ratchet list (operator dashboards, admin tools, campaign hero dates, Home live rail, listening stats, Resonance stories); crate watch panel and Sonic Radar journal labels now come from the catalog | `partial` | [#2936](https://github.com/akoita/resonate/issues/2936) |
| 4. Shared components | Done: player bar, search, sign-in button, chip and gate, confirm dialog, context menu, toasts, About box, update and signup-email prompts, skip link, Session Dock and phone Session sheet, playlist panel, email confirm and unsubscribe pages; email error codes mapped to messages. Left: other backend error families and `lib/api.ts` client messages, the notice category names (`NOTICE_CATEGORY_LABELS`) | `partial` | [#2937](https://github.com/akoita/resonate/issues/2937) |
| 5. Feature routes | Page by page, listeners' and artists' first screens first. Done: Home and its shelves, the catalog, catalog cards. Staff pages (`/admin`) stay in English | `partial` | [#838](https://github.com/akoita/resonate/issues/838) |

English and French (France) ship today. French is a preview: every screen already on the catalog is translated, and the rest still shows English until phase 5 moves it.

## Architecture decisions

| Question | Decision | Why |
| --- | --- | --- |
| Library | [`next-intl`](https://next-intl.dev) 4 | App Router and Server Components support, ICU MessageFormat, typed keys, actively maintained. |
| Locale in the URL | No prefix (`/catalog`, not `/en/catalog`). Decided by the owner on 2026-12-12. | Most of the app is signed in and not indexed; a prefix would move every route under `app/[locale]` for no gain. Public pages are served to crawlers in English (no `Accept-Language`). |
| Choosing the locale | Saved choice (`NEXT_LOCALE` cookie, one year), then `Accept-Language` by quality with regions folded (`fr-CA` gets `fr`), then the default. `resolveLocale()` in `config.ts`. | The choice works signed out and before sign-in. Reading the request makes pages render per request and responses are not cached, which the owner accepted in exchange for stable URLs. |
| Fallback | `en` (`DEFAULT_LOCALE`) | Every other catalog must have the same keys, so there is no partial fallback at runtime. |
| Catalog layout | One JSON file per locale, one top-level namespace per area (`Navigation`, `Topbar`, …) | Clear ownership; a component asks only for its namespace. |
| Direction | `<html dir>` from `localeDirection()` | Right-to-left locales lay out correctly the day one ships. |

## Where things live

| Path | Role |
| --- | --- |
| `web/src/i18n/config.ts` | `LOCALES`, `DEFAULT_LOCALE`, `LOCALE_NAMES`, `LOCALE_COOKIE`, `isLocale`, `localeDirection`, `negotiateLocale`, `resolveLocale`. The only place locale constants are declared. |
| `web/src/components/settings/LanguageSettingsPanel.tsx`, `LanguageSelect.tsx` | The language switch in Settings → Language and in the footer. Both save the cookie and reload the page. |
| `web/src/i18n/request.ts` | Per-request locale and messages for next-intl; registered in `web/next.config.js`. |
| `web/src/i18n/messages/<locale>.json` | Message catalogs, ICU syntax. |
| `web/src/i18n/global.d.ts` | Types message keys and locales: a wrong key fails `tsc`. |
| `web/src/app/layout.tsx` | Sets `lang` and `dir`, wraps the app in `NextIntlClientProvider`. |
| `web/src/i18n/catalog.test.ts` | Same keys in every locale; every message is valid ICU and formats. |
| `web/src/i18n/hardcodedStrings.test.ts` | Ratchet: migrated files may not reintroduce English as JSX text or literal labels. |
| `web/src/i18n/format.ts` | `formatNumber`, `formatCurrency`, `formatDate` with the active locale; cached `Intl` formatters. |
| `web/src/i18n/hardcodedLocale.test.ts` | Ratchet: no new hard-coded `en-US`; the legacy list may only shrink. |
| `web/src/i18n/errors.ts` | `ErrorMessage` (what to say), `useErrorText` (say it in the reader's language); `errorsEnglish.ts` has `englishErrorText` for tests. |
| `web/src/i18n/useLabels.ts` | Words the whole app shares: release and stem types, short ages ("3h ago"). Counts live under `Labels.count`. |
| `web/src/i18n/translator.ts` | `Translator<"Home">` for a helper that words something, `MessageKey<"Home">` for a constant that stores a key. |
| `web/src/i18n/testTranslator.ts` | A namespace's translator for unit tests of those helpers. |
| `web/src/i18n/testSetup.ts` | Vitest setup: a component rendered without the provider falls back to the English catalog. |

## Writing messages

- Use `useTranslations("<Namespace>")` in client components and
  `getTranslations` in server components. Never build a sentence by
  concatenating translated fragments; put the whole sentence in one message
  with placeholders: `"Signed in as {name}. Account menu."`.
- Plurals and choices use ICU: `"{count, plural, one {# track} other {# tracks}}"`.
- Keys are camelCase and describe the meaning, not the English text
  (`account.fallbackName`, not `yourAccount`).
- Data that carries a label (navigation items, route titles) stores the
  message key (`labelKey: "home"`), and the component translates it.
- Numbers, prices and dates: `formatNumber` / `formatCurrency` / `formatDate`
  from `src/i18n/format.ts` with `useLocale()`. Library functions take the
  locale as their last argument (default `DEFAULT_LOCALE`). Counts inside a
  sentence go in the message: `{count, plural, one {# track} other {# tracks}}`.
- Time zone: next-intl formats in UTC on server and browser alike. Pass
  `timeZone: "UTC"` for calendar dates; format a listener's local time of day
  in the browser after mount.
- Rich text uses tags in the message and `t.rich`:
  `"agree to the <terms>Terms</terms>"`.
- Backend errors: map the error's `code` to a key under `Errors` (keep the
  code's spelling, `contactEmail.email_unavailable`; keys that mirror no code are camelCase). Library code returns an
  `ErrorMessage`; the component renders it with `useErrorText()`. Only a
  server explanation meant for the person (a suspension reason) passes through
  as `{ text }`.
- Catalog, user and model text (track titles, artist names) is never
  translated: it renders as is.
- A helper outside a component takes the translator as its last argument
  (`formatStatus(status, t)`); a constant with a label stores `labelKey`.
- Genre and mood names on catalog music are data and stay as stored. Home's
  own mood filters are translated.
- The personalized feed's rails come worded from the server; `HomeFeedRails`
  says the known kinds from the catalog.
- When a file is fully migrated, add it to `MIGRATED_FILES` in
  `hardcodedStrings.test.ts`.

## How to test

```bash
cd web
npx vitest run src/i18n src/components/layout
npx tsc --noEmit -p .
```

Open any page: the sidebar, top bar and player bar read exactly as before, and `<html>`
carries `lang="en" dir="ltr"`.

## Known costs

- next-intl and its ICU runtime add about 58 KB (uncompressed) to the client
  chunks. The whole catalog is sent to the browser; once it grows, the
  provider should pass only the namespaces client components use.
- The package also installs build-time tooling (`@swc/core`, a file watcher)
  that the runtime image does not trace.

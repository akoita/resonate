import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Be_Vietnam_Pro, JetBrains_Mono } from "next/font/google";
import "./globals.css";
// Loaded after globals.css so the Obsidian Frequency identity refresh
// reliably wins ties over the base chrome / aid / vault rules defined
// inline in globals.css and the aid-*.css imports.
import "../styles/identity-refresh.css";
// Library v3: the Home v3 visual language for /library. Loaded after
// identity-refresh.css so it wins over the globals.css library rules; every
// selector is scoped under `.library-v3`.
import "../styles/library-v3.css";
// Player console surface (queue rows, icon buttons, gain, split buttons).
// Last so it wins over the base `.ui-btn` / `.queue-item` rules it refines.
import "../styles/player-console.css";
import "../styles/legal.css";
import "../styles/review-queue.css";
import "../styles/admin-users.css";
import "../styles/admin-agent-sessions.css";
import "../styles/admin-notices.css";
import "../styles/feature-tips.css";
// Sidebar width/fold and the Session Dock on every page; after the rest so
// its rail rules win over the older tablet ones.
import "../styles/session-layout.css";
import "../styles/track-about.css";
import "../styles/focus-banner.css";
import "../styles/track-artist-note.css";
import "../styles/ask-dj.css";
// The calm /player console (Session dock as the reference); last so it wins.
import "../styles/player-calm.css";
// The desktop app's window; only matches inside it, except the mini player button.
import "../styles/desktop-app.css";
import { getLocale } from "next-intl/server";
import { CatalogProvider } from "../i18n/CatalogProvider";
import { catalogScriptUrl } from "../i18n/catalogScript";
import { localeDirection } from "../i18n/config";
import AppShell from "../components/layout/AppShell";
import AuthProvider from "../components/auth/AuthProvider";
import SignupEmailPrompt from "../components/auth/SignupEmailPrompt";
import ZeroDevProviderClient from "../components/auth/ZeroDevProviderClient";
import { ToastProvider } from "../components/ui/Toast";
import { AppStateGuard } from "../components/system/AppStateGuard";
import UpdateAvailablePrompt from "../components/system/UpdateAvailablePrompt";
import { IdleAnimationGuard } from "../components/system/IdleAnimationGuard";
import { ImageRecovery } from "../components/system/ImageRecovery";
import { ServiceWorkerRegistrar } from "../components/system/ServiceWorkerRegistrar";
import {
  DEFAULT_SOCIAL_IMAGE,
  SITE_NAME,
  SITE_TAGLINE,
  SITE_URL_OBJECT,
  canonicalUrl,
  publicMetadata,
  socialImageUrl,
} from "../lib/seo";
import { APP_CANVAS } from "../lib/brand";
import { DESKTOP_FIRST_PAINT_SCRIPT } from "../lib/desktopApp";
import { SIDEBAR_FIRST_PAINT_SCRIPT } from "../lib/sidebarLayout";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

// Brand typeface (docs/brand/README.md): Be Vietnam Pro for body text,
// headings and the wordmark. tokens.css maps --font-sans, --font-display and
// the legacy --ds-font-* tokens onto --font-ds-body. Inter and Space Grotesk
// were retired with the brand book rollout (2026-11).
const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-ds-body",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  ...publicMetadata({
    title: SITE_NAME,
    description: SITE_TAGLINE,
    path: "/",
    image: DEFAULT_SOCIAL_IMAGE,
  }),
  // Absolute base for resolving relative Open Graph / Twitter image URLs (e.g.
  // the per-moment `opengraph-image` route, #1477). Defaults to local dev.
  metadataBase: SITE_URL_OBJECT,
  // `template` lets per-route pages set their own title via
  // `export const metadata = { title: "Library" }` and get
  // "Library · Resonate" automatically.
  title: {
    default: SITE_NAME,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_TAGLINE,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    url: canonicalUrl("/"),
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_TAGLINE,
    images: [{ url: socialImageUrl(DEFAULT_SOCIAL_IMAGE), alt: SITE_NAME }],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SITE_TAGLINE,
    images: [socialImageUrl(DEFAULT_SOCIAL_IMAGE)],
  },
};

// Browser chrome (mobile address bar, installed-app title bar) in Jet Black.
export const viewport: Viewport = {
  themeColor: APP_CANVAS,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // i18n (#838): the locale comes from src/i18n/request.ts; `dir` follows it
  // so a right-to-left locale lays out correctly once one ships.
  const locale = await getLocale();
  return (
    // suppressHydrationWarning: the inline script below may add `data-session`
    // to this element before React hydrates it.
    <html
      lang={locale}
      dir={localeDirection(locale)}
      suppressHydrationWarning
      // Font variables sit on <html> so the :root tokens in tokens.css that
      // reference them (--font-sans, --font-display) resolve.
      className={`${geistSans.variable} ${geistMono.variable} ${beVietnamPro.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* Runs before first paint. A returning listener's session lives in
          * localStorage, which the server cannot see, so the server renders the
          * signed-out top bar. This marks the document when a session is
          * stored, and CSS keeps the top bar at its signed-in height until
          * AuthProvider restores it (ConnectButton.tsx). It reads two keys and
          * sets one attribute; it never exposes their values. The key names
          * mirror TOKEN_KEY / ADDRESS_KEY in lib/authSession.ts. It also
          * applies the sidebar width and fold this device chose
          * (lib/sidebarLayout.ts), so a resized sidebar does not jump, and
          * marks the desktop app's window (lib/desktopApp.ts). */}
        <script
          // eslint-disable-next-line react/no-danger -- a fixed inline script with no dynamic text
          dangerouslySetInnerHTML={{
            __html:
              'try{if(localStorage.getItem("resonate.token")&&localStorage.getItem("resonate.address"))document.documentElement.setAttribute("data-session","stored")}catch(e){}' +
              SIDEBAR_FIRST_PAINT_SCRIPT +
              DESKTOP_FIRST_PAINT_SCRIPT,
          }}
        />
        {/* The page's messages, before any app code runs; cached until they change (i18n/catalogScript.ts). */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts -- hydration reads it */}
        <script src={catalogScriptUrl(locale)} />
        {/* Material Symbols icon font — used by the Stitch-designed home.
         * Lives in the root layout so it applies app-wide; the lint rule
         * flags page-scoped font links, not root-layout ones.
         *
         * SUBSETTED (#1491): `&icon_names=` restricts the download to the
         * glyphs we actually render. The unsubsetted variable font is
         * ~3.96 MB (51% of a cold Home page); this subset is ~25 KB.
         *
         * IMPORTANT: if you add `<span className="ms-icon">some_icon</span>` to any
         * component, you MUST add `some_icon` to the sorted list below.
         * Material Symbols icons are ligatures, so a missing glyph does not
         * fall back gracefully — the literal text ("some_icon") renders in
         * the UI instead of an icon. The guard test at
         * web/src/lib/iconFontSubset.test.ts scans src/ for `.ms-icon`
         * ligature names and fails when one is missing from this URL. */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&icon_names=add,album,arrow_forward,auto_awesome,campaign,check,chevron_left,chevron_right,close,cloud_done,error,expand_more,folder,forum,graphic_eq,group,hourglass_top,insights,library_add,library_add_check,library_music,location_on,lock,mic,person_add,person_search,play_arrow,playlist_add,progress_activity,public,queue_music,redeem,rocket_launch,search,search_off,table_rows,tune,upload_file,visibility_off,workspace_premium&display=swap"
        />
      </head>
      <body>
        {/* The locale comes from src/i18n/request.ts, the messages from the catalog script in <head>. */}
        <CatalogProvider locale={locale}>
          <ToastProvider>
            <ZeroDevProviderClient projectId={process.env.NEXT_PUBLIC_ZERODEV_PROJECT_ID}>
              <AuthProvider>
                <AppStateGuard />
                <SignupEmailPrompt />
                <AppShell>{children}</AppShell>
              </AuthProvider>
            </ZeroDevProviderClient>
            <UpdateAvailablePrompt />
            <IdleAnimationGuard />
            <ImageRecovery />
            <ServiceWorkerRegistrar />
          </ToastProvider>
        </CatalogProvider>
      </body>
    </html>
  );
}

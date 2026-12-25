"use client";

import { useTranslations } from "next-intl";
import PlayerBar from "./PlayerBar";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import { PlayerProvider } from "../../lib/playerContext";
import { GlobalPlaylistPanel } from "./GlobalPlaylistPanel";
import { useUIStore } from "../../lib/uiStore";
import { AddToPlaylistModal } from "../library/AddToPlaylistModal";
import { ResaleModal } from "../marketplace/ResaleModal";
import AgentDjContinuation from "../agent/AgentDjContinuation";
import AnalyticsConsentPrompt from "../analytics/AnalyticsConsentPrompt";
import FeedbackPrompt from "../feedback/FeedbackPrompt";
import AccountClosureNotice from "../settings/AccountClosureNotice";
import PlatformNoticeBanner from "../notifications/PlatformNoticeBanner";
import AccountStatusBanner from "../account/AccountStatusBanner";
import { TrackRepeatsDialog } from "../player/TrackRepeatsDialog";
import { DesktopControls } from "../player/DesktopControls";
import { MiniPlayerHost } from "../player/MiniPlayer";
import PlaybackIntentBridge from "../player/PlaybackIntentBridge";
import FocusSessionBanner from "../player/FocusSessionBanner";
import { LegalFooter } from "../legal/LegalFooter";
import { PersonalUploadsAccount } from "../library/PersonalUploadsAccount";
import { SessionDock, SessionSheet } from "../player/SessionDock";
import { useRef } from "react";

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = useTranslations("AppShell");
  const {
    isPlaylistPanelOpen,
    closePlaylistPanel,
    isDockAvailable,
    tracksToAddToPlaylist,
    setTracksToAddToPlaylist,
    resaleModal,
    setResaleModal,
    trackForRepeats,
    setTrackForRepeats,
  } = useUIStore();
  // Where the Session Dock can show, playlists open as its Playlists tab;
  // elsewhere (the full player, narrow screens) they keep the side drawer.
  const drawerOpen = isPlaylistPanelOpen && !isDockAvailable;
  // The area under the top bar that the Session Dock docks beside or floats over.
  const stageRef = useRef<HTMLDivElement>(null);

  return (
    <PlayerProvider>
      <PersonalUploadsAccount />
      <div className={`app-shell ${drawerOpen ? 'has-sidebar' : ''}`}>
        <a className="skip-link" href="#main-content">
          {t("skipToContent")}
        </a>
        <Sidebar />
        <div className="app-main">
          <Topbar />
          {/* #1771: a pending account deletion is announced here, in flow under
            * the topbar, so nobody has to open Settings to learn their account
            * is going away, rather than in the fixed bottom corner. */}
          <AccountClosureNotice />
          {/* #2146: an unread policy/terms/incident broadcast, dismissible,
            * in the same in-flow slot for the same reasons. */}
          <PlatformNoticeBanner />
          {/* #2147: a suspended or closed account says so here, persistently. */}
          <AccountStatusBanner />
          {/* #1772: asked from the shell, because the answer gates collection on
            * every screen — and a later policy change must be able to re-ask
            * everyone rather than wait for them to find a settings panel. In
            * flow like the notices above, so it never covers a page (#3027). */}
          <AnalyticsConsentPrompt />
          {/* #3034: one question after a first DJ session or release, never beside the one above. */}
          <FeedbackPrompt />
          <div ref={stageRef} className="app-stage">
          <main id="main-content" className="app-content" tabIndex={-1}>
            <div className="app-page">
              {/* No Suspense here: a boundary around every page defers prerendered
                * HTML into a hidden segment (late paint, briefly duplicated DOM,
                * #2290). Pages that read useSearchParams() add their own. */}
              {children}
            </div>
            <div className="app-footer-slot">
              <LegalFooter />
            </div>
          </main>
          <SessionDock stageRef={stageRef} />
          </div>
          <PlayerBar />
          {/* #2824: a focus session an assistant started, with Stop, just above the bar. */}
          <FocusSessionBanner />
          <SessionSheet />
        </div>
        <GlobalPlaylistPanel isOpen={drawerOpen} onClose={closePlaylistPanel} autoOpenOnEdge={!isDockAvailable} />
        <AddToPlaylistModal
          tracks={tracksToAddToPlaylist}
          onClose={() => setTracksToAddToPlaylist(null)}
        />
        <TrackRepeatsDialog
          tracks={trackForRepeats}
          onClose={() => setTrackForRepeats(null)}
        />
        <ResaleModal
          modal={resaleModal}
          onClose={() => setResaleModal(null)}
        />
      </div>
      <PlaybackIntentBridge />
      <MiniPlayerHost />
      <DesktopControls />
      {/* Keeps a live AI DJ set going on every page, not just while Home is open. */}
      <AgentDjContinuation />
    </PlayerProvider>

  );
}

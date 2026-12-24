import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Ratchet for the i18n migration (#838). Files listed here have moved their
 * user-visible text to src/i18n/messages; this test keeps new English from
 * creeping back in as JSX text or as a literal label attribute. Add a file
 * once it is migrated. The list may only grow.
 */
const MIGRATED_FILES = [
  "src/app/artist/[id]/page.tsx",
  "src/app/artist/analytics/page.tsx",
  "src/app/artist/catalog/page.tsx",
  "src/app/artist/management/page.tsx",
  "src/app/artist/onboarding/page.tsx",
  "src/app/artist/remix-approvals/page.tsx",
  "src/app/catalog/artists/[name]/page.tsx",
  "src/app/catalog/page.tsx",
  "src/app/collection/page.tsx",
  "src/app/community/page.tsx",
  "src/app/dj/page.tsx",
  "src/app/library/artists/[name]/page.tsx",
  "src/app/listening/page.tsx",
  "src/app/not-found.tsx",
  "src/app/player/page.tsx",
  "src/app/report/page.tsx",
  "src/app/report/respond/page.tsx",
  "src/app/resonance/artist/page.tsx",
  "src/app/resonance/page.tsx",
  "src/app/settings/page.tsx",
  "src/app/shows/create/page.tsx",
  "src/app/sonic-radar/SonicRadarActionCard.tsx",
  "src/app/sonic-radar/page.tsx",
  "src/app/wallet/page.tsx",
  "src/components/account/AccountStatusBanner.tsx",
  "src/components/agent/AgentCommandBar.tsx",
  "src/components/agent/AgentDjContinuation.tsx",
  "src/components/agent/AgentHistoryCard.tsx",
  "src/components/agent/AgentMyMixEditor.tsx",
  "src/components/agent/AgentSessionAside.tsx",
  "src/components/agent/AgentSessionPanel.tsx",
  "src/components/agent/AgentSessionPrompt.tsx",
  "src/components/agent/AgentUpNextCard.tsx",
  "src/components/agent/AskDjBox.tsx",
  "src/components/agent/DjFirstVisit.tsx",
  "src/components/agent/DjMeanwhile.tsx",
  "src/components/agent/DjNameOffer.tsx",
  "src/components/agent/DjPickRules.tsx",
  "src/components/agent/StartDjFromSeedButton.tsx",
  "src/components/agent/djSessionStart.ts",
  "src/components/agent/djSetup.ts",
  "src/components/agent/useDjFirstPicks.ts",
  "src/components/agent/useDjUpNext.ts",
  "src/components/analytics/AnalyticsConsentPrompt.tsx",
  "src/components/artist/ArtistClaimCenter.tsx",
  "src/components/artist/ArtistClaimRequestPanel.tsx",
  "src/components/artist/ArtistEnrichmentPanel.tsx",
  "src/components/artist/ArtistPicturePicker.tsx",
  "src/components/artist/ArtistSocialLinksRow.tsx",
  "src/components/artist/ArtistTopTracks.tsx",
  "src/components/artist/FollowArtistButton.tsx",
  "src/components/artist/UploadsForChoice.tsx",
  "src/components/auth/ArtistGate.tsx",
  "src/components/auth/AuthGate.tsx",
  "src/components/auth/ConfirmAccountDialog.tsx",
  "src/components/auth/ConnectButton.tsx",
  "src/components/auth/SignedInChip.tsx",
  "src/components/auth/SignupEmailPrompt.tsx",
  "src/components/catalog/CatalogAccessNotice.tsx",
  "src/components/catalog/CatalogArtistCard.tsx",
  "src/components/catalog/CatalogPlaylistCard.tsx",
  "src/components/catalog/CatalogReleaseCard.tsx",
  "src/components/catalog/CatalogStemTrackRow.tsx",
  "src/components/catalog/CompositionEditor.tsx",
  "src/components/catalog/ReleaseCompositionSection.tsx",
  "src/components/catalog/useCatalogReleaseActions.tsx",
  "src/components/catalog/usePlaylistCardActions.tsx",
  "src/components/community/CohortRoomConversation.tsx",
  "src/components/community/CommunityBenefitsPanel.tsx",
  "src/components/community/CommunityMessageItem.tsx",
  "src/components/community/PublicCommunityProfile.tsx",
  "src/components/community/roomAccess.tsx",
  "src/components/consent/DeliveryConsentStep.tsx",
  "src/components/consent/ReleaseHeldDeliveryDialog.tsx",
  "src/components/content/AiDisclosureBadge.tsx",
  "src/components/content/TrackArtistIntroEditor.tsx",
  "src/components/content/TrackArtistNoteEditor.tsx",
  "src/components/content/TrackCredits.tsx",
  "src/components/content/TrackDescriptorEditor.tsx",
  "src/components/content/TrackDescriptorTags.tsx",
  "src/components/crates/CrateWatchView.tsx",
  "src/components/create/AdultConfirmation.tsx",
  "src/components/download/DesktopAppLink.tsx",
  "src/components/download/DownloadView.tsx",
  "src/components/email/EmailLinkPages.tsx",
  "src/components/email/EmailPromptCard.tsx",
  "src/components/feedback/FeedbackButton.tsx",
  "src/components/feedback/FeedbackForm.tsx",
  "src/components/feedback/FeedbackPrompt.tsx",
  "src/components/help/HelpSurfaceNotice.tsx",
  "src/components/home/DropsShelf.tsx",
  "src/components/home/HomeAiDjCard.tsx",
  "src/components/home/HomeFeedRails.tsx",
  "src/components/home/HomeHeroSkeleton.tsx",
  "src/components/home/HomePlayHero.tsx",
  "src/components/home/HomeShelf.tsx",
  "src/components/home/HomeTile.tsx",
  "src/components/home/HomeTuner.tsx",
  "src/components/home/JumpBackIn.tsx",
  "src/components/home/LiveEventRail.tsx",
  "src/components/home/PopularityRails.tsx",
  "src/components/home/StemLab.tsx",
  "src/components/layout/AppShell.tsx",
  "src/components/layout/GlobalPlaylistPanel.tsx",
  "src/components/layout/HistoryButtons.tsx",
  "src/components/layout/NotFoundView.tsx",
  "src/components/layout/PlayerBar.tsx",
  "src/components/layout/SavedPlaylistsSection.tsx",
  "src/components/layout/Sidebar.tsx",
  "src/components/layout/SidebarEdge.tsx",
  "src/components/layout/Topbar.tsx",
  "src/components/layout/TopbarSearch.tsx",
  "src/components/legal/LegalFooter.tsx",
  "src/components/library/AddToPlaylistModal.tsx",
  "src/components/library/AlbumLookup.tsx",
  "src/components/library/AlsoOnResonate.tsx",
  "src/components/library/LocalFileDialogs.tsx",
  "src/components/library/OtherDeviceFilesNotice.tsx",
  "src/components/library/OwnMusic.tsx",
  "src/components/library/PlaylistDetail.tsx",
  "src/components/library/PlaylistLayout.tsx",
  "src/components/library/PlaylistShareControl.tsx",
  "src/components/library/PlaylistSidebar.tsx",
  "src/components/library/PublicPlaylistView.tsx",
  "src/components/library/useAddToPlaylist.tsx",
  "src/components/notifications/NotificationBell.tsx",
  "src/components/notifications/NotificationPreferences.tsx",
  "src/components/notifications/PlatformNoticeBanner.tsx",
  "src/components/notifications/PlatformNoticeItems.tsx",
  "src/components/notifications/ServiceStatusLine.tsx",
  "src/components/participation/ArtistParticipationPanel.tsx",
  "src/components/payments/FundingActions.tsx",
  "src/components/payments/PayoutEligibilityNotice.tsx",
  "src/components/player/ClearQueueButton.tsx",
  "src/components/player/CollectionPlayButton.tsx",
  "src/components/player/FocusSessionBanner.tsx",
  "src/components/player/ListeningControls.tsx",
  "src/components/player/MiniPlayer.tsx",
  "src/components/player/MixerConsole.tsx",
  "src/components/player/PlayerConsoleLayoutControls.tsx",
  "src/components/player/PlayerDjQueueHeader.tsx",
  "src/components/player/PlayerQueueDjMark.tsx",
  "src/components/player/QueueActionsButton.tsx",
  "src/components/player/QueueDropLanes.tsx",
  "src/components/player/SaveQueuePlaylist.tsx",
  "src/components/player/SessionDock.tsx",
  "src/components/player/SongStage.tsx",
  "src/components/player/TrackRepeatsDialog.tsx",
  "src/components/player/TrackSelectionBar.tsx",
  "src/components/release/LicensingInfoSection.tsx",
  "src/components/release/MoreByArtist.tsx",
  "src/components/release/OfficialStemsPanel.tsx",
  "src/components/release/PayoutSplitPreview.tsx",
  "src/components/release/PricingTemplates.tsx",
  "src/components/release/ProcessingFailureCallout.tsx",
  "src/components/release/ReleaseAbout.tsx",
  "src/components/release/ReleaseArtistNote.tsx",
  "src/components/release/ReleaseImageLinks.tsx",
  "src/components/release/ReleaseLive.tsx",
  "src/components/release/ReleaseOverviewStrip.tsx",
  "src/components/release/ReleaseShareButton.tsx",
  "src/components/resonance/ResonanceCards.tsx",
  "src/components/resonance/ResonanceHomeBanner.tsx",
  "src/components/resonance/ResonanceSharePanel.tsx",
  "src/components/resonance/ResonanceStory.tsx",
  "src/components/resonance/ResonanceVisuals.tsx",
  "src/components/resonance/SharedResonance.tsx",
  "src/components/settings/AccountClosureNotice.tsx",
  "src/components/settings/AccountClosurePanel.tsx",
  "src/components/settings/AddEmailSignIn.tsx",
  "src/components/settings/AddPasskeySignIn.tsx",
  "src/components/settings/AgentDjSettingsPanel.tsx",
  "src/components/settings/AnalyticsConsentSettingsPanel.tsx",
  "src/components/settings/ArtistParticipationSettingsPanel.tsx",
  "src/components/settings/ArtistPayoutPanel.tsx",
  "src/components/settings/BillingCurrencyChoice.tsx",
  "src/components/settings/BuyCredits.tsx",
  "src/components/settings/ConnectedAssistantsPanel.tsx",
  "src/components/settings/DataExportPanel.tsx",
  "src/components/settings/DesktopSettingsPanel.tsx",
  "src/components/settings/EmailNoticesPanel.tsx",
  "src/components/settings/FeatureTipsSettingsPanel.tsx",
  "src/components/settings/FeedbackPromptToggle.tsx",
  "src/components/settings/FoundingArtistInvitationsPanel.tsx",
  "src/components/settings/GetPaidPanel.tsx",
  "src/components/settings/LanguageSelect.tsx",
  "src/components/settings/LanguageSettingsPanel.tsx",
  "src/components/settings/ListenerCohortsPanel.tsx",
  "src/components/settings/ManageEmailSignIn.tsx",
  "src/components/settings/PlanBilling.tsx",
  "src/components/settings/SignInMethodsPanel.tsx",
  "src/components/settings/TasteDriftHint.tsx",
  "src/components/settings/UploadsForSettings.tsx",
  "src/components/settings/UsageBillingPanel.tsx",
  "src/components/settings/WithdrawContract.tsx",
  "src/components/share/ActionShare.tsx",
  "src/components/shows/ArtistCampaignLink.tsx",
  "src/components/shows/CampaignCard.tsx",
  "src/components/shows/CampaignCommunityPanel.tsx",
  "src/components/shows/CampaignDetailHero.tsx",
  "src/components/shows/CampaignDetailView.tsx",
  "src/components/shows/CampaignDraftEditGate.tsx",
  "src/components/shows/CampaignDraftOwnerBar.tsx",
  "src/components/shows/CampaignEditView.tsx",
  "src/components/shows/CampaignGallery.tsx",
  "src/components/shows/CampaignHero.tsx",
  "src/components/shows/CampaignMobilePledgeBar.tsx",
  "src/components/shows/CampaignProgress.tsx",
  "src/components/shows/CampaignShare.tsx",
  "src/components/shows/CampaignTrustPanel.tsx",
  "src/components/shows/CampaignViewerLookup.tsx",
  "src/components/shows/ShowInterestOwnerPanel.tsx",
  "src/components/shows/ShowInterestPanel.tsx",
  "src/components/shows/ShowsCampaignFilters.tsx",
  "src/components/shows/ShowsExplorer.tsx",
  "src/components/social/SocialShare.tsx",
  "src/components/support/SupportRequestForm.tsx",
  "src/components/system/AppStateGuard.tsx",
  "src/components/system/DesktopUpdatePrompt.tsx",
  "src/components/system/SessionResetDialog.tsx",
  "src/components/system/UpdateAvailablePrompt.tsx",
  "src/components/takedown/TakedownReportForm.tsx",
  "src/components/track/TrackAboutPanel.tsx",
  "src/components/ui/AboutModal.tsx",
  "src/components/ui/CardQueueButton.tsx",
  "src/components/ui/ConfirmDialog.tsx",
  "src/components/ui/ContextMenu.tsx",
  "src/components/ui/ErrorDetailsDialog.tsx",
  "src/components/ui/FileDropZone.tsx",
  "src/components/ui/PromptModal.tsx",
  "src/components/ui/Toast.tsx",
  "src/components/ui/TrackActionMenu.tsx",
  "src/components/upload/AiDeclaration.tsx",
  "src/components/upload/CoverPicker.tsx",
  "src/components/upload/StakeDepositCard.tsx",
  "src/components/upload/StakeFundingPanel.tsx",
  "src/components/upload/UploadDrafts.tsx",
  "src/components/upload/UploadFold.tsx",
  "src/components/upload/UploadLimitsNotice.tsx",
  "src/components/upload/UploadProgress.tsx",
  "src/components/upload/UploadTrackCard.tsx",
  "src/components/wallet/FeeMoneyHelp.tsx",
  "src/components/wallet/FreeTestDollarsCard.tsx",
  "src/components/wallet/MyStakesCard.tsx",
  "src/components/wallet/VaultBalanceCard.tsx",
  "src/components/wallet/VaultHero.tsx",
  "src/components/wallet/VaultSmartAccountCard.tsx",
  "src/components/wallet/WelcomeMoneyCard.tsx",
  "src/lib/agentDjRequestSummary.ts",
  "src/lib/agentPickReason.ts",
  "src/lib/agentRightNow.ts",
  "src/lib/agentSessionRequest.ts",
  "src/lib/agentSteer.ts",
  "src/lib/agentUpNext.ts",
  "src/lib/djPickReasonText.ts",
  "src/lib/trackAbout.ts",
];

const LABEL_ATTRIBUTES = ["aria-label", "title", "placeholder", "alt", "ariaLabel", "label"];

/** Lines that hold user-visible English outside a message call. */
export function hardcodedText(source: string): string[] {
  const findings: string[] = [];
  const attributes = LABEL_ATTRIBUTES.join("|");
  source.split("\n").forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("{/*")) return;
    // An icon font's ligature name is a glyph, not text.
    if (/className="ms-icon[^>]*>\w*<\/span>/.test(line)) return;
    const where = `${index + 1}: ${trimmed}`;
    // A literal label attribute: aria-label="Open menu", title={"Help"}, title={`Help`}.
    if (new RegExp("(^|\\s)(" + attributes + ")=\\{?[\"'`][^\"'`]*[A-Za-z]{2}").test(line)) findings.push(where);
    // A literal label property: { label: "Profile" }, name: 'Home'.
    if (/(^|[\s{,])(label|name|title|ariaLabel|text)\s*:\s*["'`][^"'`]*[A-Za-z]{2}/.test(line)) findings.push(where);
    // Text between tags: <span>Signed in</span>, <span>Crates & Stems</span>.
    // An HTML entity alone (&times;) is a symbol, not text.
    if (/>[^<>{}]*[A-Za-z]{2}[^<>{}]*<\//.test(line.replace(/&[a-z]+;/g, ""))) findings.push(where);
    // A capitalised string picked by a condition: x ? "Pause" : "Play".
    if (/[?:]\s*["'`][A-Z][a-z]+[^"'`]*["'`]/.test(line) && !/case\s/.test(line)) findings.push(where);
    // A line of bare JSX text.
    if (/^[A-Z][A-Za-z'’&,.!? -]*[a-z.!?]$/.test(trimmed) && !/[;=(){}]/.test(trimmed)) findings.push(where);
  });
  return [...new Set(findings)];
}

describe("hardcoded user-visible text (#838)", () => {
  it.each(MIGRATED_FILES)("%s takes its text from the message catalog", (file) => {
    const source = readFileSync(path.resolve(__dirname, "../..", file), "utf8");
    expect(hardcodedText(source)).toEqual([]);
  });

  it("flags the patterns it is meant to catch", () => {
    expect(hardcodedText('<button aria-label="Open menu">')).toHaveLength(1);
    expect(hardcodedText("<span>Signed in</span>")).toHaveLength(1);
    expect(hardcodedText("          Signed in")).toHaveLength(1);
    expect(hardcodedText("<span>Crates & Stems</span>")).toHaveLength(1);
    expect(hardcodedText("          Crates & Stems")).toHaveLength(1);
    expect(hardcodedText('<a title={"Help"}>')).toHaveLength(1);
    expect(hardcodedText("<a title={`Help me`}>")).toHaveLength(1);
    expect(hardcodedText('  { label: "Downloads", href: "/downloads" },')).toHaveLength(1);
    expect(hardcodedText('aria-label={muted ? "Unmute" : "Mute"}')).toHaveLength(1);
    expect(hardcodedText('<span>{t("signedIn")}</span>')).toEqual([]);
    expect(hardcodedText('label: t("account.signOut"),')).toEqual([]);
    expect(hardcodedText("items.map((item) => <Row key={item.href} />)")).toEqual([]);
    expect(hardcodedText('<svg viewBox="0 0 24 24" fill="none">')).toEqual([]);
    expect(hardcodedText("<button>&times;</button>")).toEqual([]);
    expect(hardcodedText("<span>&nbsp;Close</span>")).toHaveLength(1);
  });
});

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  CommunityCohort,
  CommunityCohortDetailResponse,
  CommunityCohortRoomResponse,
  CommunityCohortSuggestionsResponse,
} from "../../lib/api";
import {
  cohortPrimaryAction,
  cohortStatusLabel,
  cohortTypeLabel,
  hasVisibleSelectedCohort,
  ListenerCohortsContent,
} from "./ListenerCohortsPanel";
import { testTranslator } from "../../i18n/testTranslator";

const t = testTranslator("Cohorts");

function cohort(overrides: Partial<CommunityCohort> = {}): CommunityCohort {
  return {
    id: "cohort-1",
    cohortType: "taste",
    reasonCode: "taste:ambient",
    title: "Ambient night listeners",
    safeExplanation: "A privacy-safe group for listeners exploring ambient releases.",
    minimumSize: 5,
    visibleMemberCount: 18,
    memberCountLabel: "18+ listeners",
    status: "suggested",
    membership: {
      status: "suggested",
      suggestedAt: "2026-06-01T00:00:00.000Z",
      joinedAt: null,
      leftAt: null,
      hiddenAt: null,
    },
    expiresAt: null,
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z",
    ...overrides,
  };
}

function suggestions(cohorts: CommunityCohort[]): CommunityCohortSuggestionsResponse {
  return {
    schemaVersion: "community-cohort-suggestions/v1",
    cohorts,
    privacy: {
      minimumSizeEnforced: true,
      explanationScope: "cohort_level",
      otherListenerIdentities: "redacted",
    },
  };
}

function detail(overrides: Partial<CommunityCohortDetailResponse> = {}): CommunityCohortDetailResponse {
  return {
    schemaVersion: "community-cohort-detail/v1",
    cohort: {
      id: "cohort-1",
      cohortType: "taste",
      reasonCode: "taste:ambient",
      title: "Ambient night listeners",
      safeExplanation: "A privacy-safe group for listeners exploring ambient releases.",
      memberCountLabel: "10+ listeners",
      status: "suggested",
      membership: {
        status: "suggested",
        suggestedAt: "2026-06-01T00:00:00.000Z",
        joinedAt: null,
        leftAt: null,
        hiddenAt: null,
      },
      expiresAt: null,
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z",
    },
    context: {
      signalLabel: "Shared listening signal",
      reasonCode: "taste:ambient",
      memberCountLabel: "10+ listeners",
      visibility: "suggested_or_joined_members_only",
      status: "suggested",
    },
    actions: [
      {
        id: "browse_marketplace",
        label: "Browse stems",
        description: "Explore stems and releases while this cohort context is fresh.",
        href: "/crates?tab=stems",
        status: "available",
      },
    ],
    redactions: [
      "Only opted-in public or community profile summaries can appear.",
      "Private, hidden, left, and non-joined members stay anonymous.",
      "Wallet addresses and exact private membership details are not exposed.",
      "Raw listening history is never shown on cohort detail.",
    ],
    privacy: {
      minimumSizeEnforced: true,
      memberCountsAreBucketed: true,
      otherListenerIdentities: "redacted",
      walletAddresses: "redacted",
      rawListeningHistory: "redacted",
      visibilityScope: "authenticated_visible_membership",
    },
    ...overrides,
  };
}

function cohortRoom(overrides: Partial<CommunityCohortRoomResponse> = {}): CommunityCohortRoomResponse {
  return {
    schemaVersion: "community-cohort-room/v1",
    cohort: detail().cohort,
    room: {
      id: "room-1",
      roomType: "cohort",
      ownerType: "cohort",
      ownerId: "cohort-1",
      artistId: null,
      title: "Ambient night listeners Room",
      description: "Private room for joined members.",
      status: "active",
      membership: {
        role: "cohort_member",
        status: "active",
        joinedAt: "2026-06-01T01:00:00.000Z",
        endedAt: null,
      },
      access: { joinable: true, reason: "cohort_joined" },
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T00:00:00.000Z",
    },
    emptyState: {
      title: "Cohort room is ready",
      description: "Start with a track, stem, show, or scene signal that belongs in this privacy-safe cohort.",
    },
    privacy: {
      onChain: false,
      otherListenerIdentities: "redacted",
      memberList: "not_exposed",
      walletAddresses: "redacted",
      rawListeningHistory: "redacted",
      accessDerivedServerSide: true,
      moderation: "community_moderation_queue",
    },
    ...overrides,
  };
}

function contentProps(overrides: Partial<React.ComponentProps<typeof ListenerCohortsContent>> = {}) {
  return {
    suggestions: suggestions([]),
    selectedCohortId: null,
    detail: null,
    cohortRoom: null,
    loading: false,
    detailLoading: false,
    roomLoading: false,
    detailError: null,
    roomError: null,
    consentEnabled: true,
    actionId: null,
    onOpenDetail: vi.fn(),
    onCloseDetail: vi.fn(),
    onLoadRoom: vi.fn(),
    onJoinRoom: vi.fn(),
    onJoin: vi.fn(),
    onLeave: vi.fn(),
    onHide: vi.fn(),
    ...overrides,
  };
}

describe("ListenerCohortsPanel", () => {
  it("renders disabled-consent guidance before showing cohort actions", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        consentEnabled: false,
      })} />,
    );

    expect(html).toContain("Community matching is off");
    expect(html).not.toContain(">Join</button>");
  });

  it("renders suggested cohorts with safe explanations and join/hide actions", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
      })} />,
    );

    expect(html).toContain("Ambient night listeners");
    // Tiles carry a plain sentence; the privacy explanation lives in the detail sheet.
    expect(html).toContain("People who play a lot of Ambient night.");
    expect(html).toContain("18+ listeners");
    expect(html).toContain("Suggested for you");
    expect(html).not.toContain("taste:ambient");
    expect(html).toContain("Details: Ambient night listeners");
    expect(html).toContain("Join");
    expect(html).toContain("aria-label=\"Hide Ambient night listeners\"");
  });

  it("locks all actions on a cohort while one action is pending", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        actionId: "join:cohort-1",
      })} />,
    );

    expect(html).toMatch(/<button[^>]*disabled[^>]*>Joining\.\.\.<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*aria-label="Hide Ambient night listeners"/);
  });

  it("renders joined cohorts under Joined, with Leave in the detail sheet and no hide action", () => {
    const joined = cohort({
      membership: {
        status: "joined",
        suggestedAt: "2026-06-01T00:00:00.000Z",
        joinedAt: "2026-06-01T01:00:00.000Z",
        leftAt: null,
        hiddenAt: null,
      },
    });
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([joined]),
      })} />,
    );

    expect(cohortPrimaryAction(joined)).toBe("leave");
    expect(html).toContain(">Joined<");
    expect(html).toContain("Open");
    expect(html).not.toContain("Hide");
    expect(html).not.toContain("Suggested for you");

    const withDetail = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([joined]),
        selectedCohortId: "cohort-1",
        detail: detail({ cohort: { ...detail().cohort, membership: joined.membership } }),
      })} />,
    );
    expect(withDetail).toContain("Leave");
  });

  it("renders left cohorts with rejoin and hide actions", () => {
    const left = cohort({
      membership: {
        status: "left",
        suggestedAt: "2026-06-01T00:00:00.000Z",
        joinedAt: "2026-06-01T01:00:00.000Z",
        leftAt: "2026-06-02T01:00:00.000Z",
        hiddenAt: null,
      },
    });
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([left]),
      })} />,
    );

    expect(cohortPrimaryAction(left)).toBe("join");
    expect(html).toContain("Rejoin");
    expect(html).toContain("Hide");
  });

  it("shows an empty state when all cohorts are hidden or unavailable", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([
          cohort({
            membership: {
              status: "hidden",
              suggestedAt: "2026-06-01T00:00:00.000Z",
              joinedAt: null,
              leftAt: null,
              hiddenAt: "2026-06-01T01:00:00.000Z",
            },
          }),
        ]),
      })} />,
    );

    expect(html).toContain("No cohort suggestions yet");
    expect(html).not.toContain("Ambient night listeners");
  });

  it("labels supported cohort types for compact card metadata", () => {
    expect(cohortTypeLabel("artist_affinity", t)).toBe("Artist affinity");
    expect(cohortTypeLabel("city_scene", t)).toBe("City scene");
    expect(cohortTypeLabel("unknown", t)).toBe("Community");
  });

  it("detects when a selected cohort is no longer visible after refresh", () => {
    const hidden = cohort({
      membership: {
        status: "hidden",
        suggestedAt: "2026-06-01T00:00:00.000Z",
        joinedAt: null,
        leftAt: null,
        hiddenAt: "2026-06-01T01:00:00.000Z",
      },
    });

    expect(hasVisibleSelectedCohort([cohort()], "cohort-1")).toBe(true);
    expect(hasVisibleSelectedCohort([cohort({ id: "cohort-2" })], "cohort-1")).toBe(false);
    expect(hasVisibleSelectedCohort([hidden], "cohort-1")).toBe(false);
    expect(hasVisibleSelectedCohort([], null)).toBe(true);
  });

  it("renders selected cohort detail with music action and redaction copy", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detail: detail(),
      })} />,
    );

    expect(html).toContain("Cohort detail");
    expect(html).toContain("Browse stems");
    expect(html).toContain("href=\"/crates?tab=stems\"");
    expect(html).toContain("10+ listeners");
    expect(html).toContain("Only opted-in public or community profile summaries can appear.");
    expect(html).toContain("Private, hidden, left, and non-joined members stay anonymous.");
    expect(html).toContain("Wallet addresses and exact private membership details are not exposed.");
    expect(html).not.toContain("visibleMemberCount");
    expect(html).not.toContain("minimumSize");
  });

  it("renders opted-in cohort member summaries without private members", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detail: detail({
          memberVisibility: {
            visibilityScope: "joined_public_or_community_profiles",
            memberListLabel: "Opted-in cohort members",
            anonymousMemberLabel: "Private and non-joined members stay anonymous.",
            visibleMemberLimit: 6,
            visibleMembers: [
              {
                memberKey: "visible-member-0",
                userId: "public-listener",
                displayName: "Public Listener",
                avatarUrl: "https://example.test/public-listener.png",
                profileVisibility: "public",
                cohortMembershipStatus: "joined",
                profileHref: "/community/profile/public-listener",
              },
              {
                memberKey: "visible-member-1",
                userId: null,
                displayName: "Community Listener",
                avatarUrl: null,
                profileVisibility: "community",
                cohortMembershipStatus: "joined",
                profileHref: null,
              },
            ],
            currentViewer: {
              canAppear: true,
              profileVisibility: "community",
              cohortMembershipStatus: "joined",
              matchingConsentEnabled: true,
              reason: "Your profile can appear in joined cohort previews.",
            },
          },
        }),
      })} />,
    );

    expect(html).toContain("Member visibility");
    expect(html).toContain("Opted-in cohort members");
    expect(html).toContain("Public Listener");
    expect(html).toContain("Public profile");
    expect(html).toContain("Community Listener");
    expect(html).toContain("Community profile");
    expect(html).toContain("href=\"/community/profile/public-listener\"");
    expect(html).not.toContain("community-listener");
    expect(html).toContain("You can appear");
    expect(html).toContain("Your profile can appear in joined cohort previews.");
    expect(html).toContain("Private and non-joined members stay anonymous.");
    expect(html).not.toContain("Private Listener");
    expect(html).not.toContain("private-listener");
    expect(html).not.toContain("@test.resonate");
  });

  it("renders anonymous cohort member empty state and current-listener visibility copy", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detail: detail({
          memberVisibility: {
            visibilityScope: "joined_public_or_community_profiles",
            memberListLabel: "No visible members yet",
            anonymousMemberLabel: "Private and non-joined members stay anonymous.",
            visibleMemberLimit: 6,
            visibleMembers: [],
            currentViewer: {
              canAppear: false,
              profileVisibility: "private",
              cohortMembershipStatus: "suggested",
              matchingConsentEnabled: true,
              reason: "Join this cohort before your community profile can appear here.",
            },
          },
        }),
      })} />,
    );

    expect(html).toContain("No visible members yet");
    expect(html).toContain("Nobody has opted in to appear yet");
    expect(html).toContain("You are hidden");
    expect(html).toContain("Join this cohort before your community profile can appear here.");
    expect(html).toContain("Private and non-joined members stay anonymous.");
  });

  it("renders joined cohort room state without exposing a member list", () => {
    const joined = cohort({
      membership: {
        status: "joined",
        suggestedAt: "2026-06-01T00:00:00.000Z",
        joinedAt: "2026-06-01T01:00:00.000Z",
        leftAt: null,
        hiddenAt: null,
      },
    });
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([joined]),
        selectedCohortId: "cohort-1",
        detail: detail({
          cohort: {
            ...detail().cohort,
            membership: joined.membership,
            status: "active",
          },
        }),
        cohortRoom: cohortRoom(),
      })} />,
    );

    expect(html).toContain("Cohort room");
    expect(html).toContain("Ambient night listeners Room");
    expect(html).toContain("Member list hidden");
    expect(html).toContain("Moderated");
    expect(html).toContain("Room ready");
    expect(html).toContain("listener-cohort-detail__room-status");
    expect(html).not.toContain("wallet");
  });

  it("renders a locked cohort room state until the listener joins the cohort", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detail: detail(),
        cohortRoom: null,
      })} />,
    );

    expect(html).toContain("Join required");
    expect(html).toContain("Join this cohort before opening its private room.");
    expect(html).not.toContain("Join room");
  });

  it("renders detail unavailable state when the backend no longer exposes a cohort", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detailError: "This cohort is no longer available for your current visibility settings.",
      })} />,
    );

    expect(html).toContain("Cohort detail unavailable");
    expect(html).toContain("This cohort is no longer available");
  });

  it("renders detail loading state before aggregate context is available", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detailLoading: true,
      })} />,
    );

    expect(html).toContain("Loading cohort detail...");
    expect(html).toContain("Loading privacy-safe cohort context...");
    expect(html).not.toContain("Browse stems");
  });

  it("humanizes membership status labels for display", () => {
    expect(cohortStatusLabel("suggested", t)).toBe("Suggested");
    expect(cohortStatusLabel("joined", t)).toBe("Joined");
    expect(cohortStatusLabel("left", t)).toBe("Left");
    expect(cohortStatusLabel("mystery", t)).toBe("Mystery");
  });

  it("renders a humanized status badge instead of the raw enum on cards", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
      })} />,
    );

    expect(html).toContain("listener-cohort-card--suggested");
    expect(html).not.toContain(">suggested<");

    const left = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort({ membership: { ...cohort().membership, status: "left" } })]),
      })} />,
    );
    expect(left).toContain("listener-cohort-card__status--left");
    expect(left).toContain(">Left<");
  });

  it("exposes the details toggle state to assistive technology", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detail: detail(),
      })} />,
    );

    expect(html).toContain("aria-controls=\"listener-cohort-detail\"");
    expect(html).toContain("id=\"listener-cohort-detail\"");
    expect(html).toContain("Hide details");
    expect(html).toContain("<dialog");
  });

  it("splits joined and suggested cohorts and offers kind filters when kinds differ", () => {
    const joined = cohort({ id: "cohort-2", title: "Soul listeners", membership: { ...cohort().membership, status: "joined" } });
    const artist = cohort({ id: "cohort-3", cohortType: "artist_affinity", title: "Mawa Traore listeners" });
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort(), joined, artist]),
      })} />,
    );

    expect(html.indexOf("Joined")).toBeLessThan(html.indexOf("Suggested for you"));
    expect(html).toContain("aria-label=\"Show communities by kind\"");
    expect(html).toContain("Genres");
    expect(html).toContain("Artists");
    expect(html).toContain("Fans who keep coming back to Mawa Traore.");
  });

  it("previews long groups and offers Show all", () => {
    const many = Array.from({ length: 11 }, (_, index) => cohort({ id: `c-${index}`, title: `Genre ${index} listeners` }));
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({ suggestions: suggestions(many) })} />,
    );

    expect(html).toContain("Show all 11");
    expect(html).toContain("Genre 7 listeners");
    expect(html).not.toContain("Genre 8 listeners");
    // One kind only: no filter row.
    expect(html).not.toContain("Show communities by kind");
  });

  it("disables coming-soon actions instead of rendering them as live links", () => {
    const html = renderToStaticMarkup(
      <ListenerCohortsContent {...contentProps({
        suggestions: suggestions([cohort()]),
        selectedCohortId: "cohort-1",
        detail: detail({
          actions: [
            {
              id: "cohort_room",
              label: "Open cohort room",
              description: "Shared listening rooms arrive in a later milestone.",
              href: "/community/rooms/cohort-1",
              status: "coming_soon",
            },
          ],
        }),
      })} />,
    );

    expect(html).toContain("Open cohort room");
    expect(html).toContain("Coming soon");
    expect(html).toContain("aria-disabled=\"true\"");
    expect(html).not.toContain("href=\"/community/rooms/cohort-1\"");
  });
});

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  connectArtistDiscordBridge,
  createArtistBenefitRule,
  createCommunityRoomMessage,
  deleteCommunityMessage,
  disconnectArtistDiscordBridge,
  enableArtistCommunity,
  expireArtistBenefitRule,
  getArtistDiscordBridge,
  joinCommunityRoom,
  leaveCommunityRoom,
  listArtistCommunityRooms,
  listArtistBenefitRules,
  listCommunityRoomMessages,
  moderateCommunityRoomMember,
  pauseArtistBenefitRule,
  reportCommunityMessage,
  retryArtistDiscordAttempt,
  testArtistDiscordBridge,
  type ArtistProfile,
  type CommunityBenefitRule,
  type CommunityBenefitType,
  type CommunityArtistRoom,
  type CommunityArtistRoomsResponse,
  type CommunityDiscordBridge,
  type CommunityMessage,
} from "../../lib/api";
import { recordProductAnalytics } from "../../lib/productAnalytics";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../ui/Button";
import { CommunityMessageItem, communityMessageRemoved } from "./CommunityMessageItem";
import { RoomCard } from "./RoomCard";
import { artistRoomAccessModel, roomAccessLockedReason } from "./roomAccess";
import type { Translator } from "../../i18n/translator";

type ArtistCommunityTabProps = {
  artistId: string;
  artist: ArtistProfile | null;
};

type RoomActionState = {
  label: string;
  disabled: boolean;
  reason: string;
};

type BenefitTemplate = "artist_holders" | "moment_collectors" | "campaign_supporters" | "collector_badge" | "holder_role";

type CommunityKey = Parameters<Translator<"Community">>[0];

const BENEFIT_TYPE_OPTIONS: Array<{ value: CommunityBenefitType; labelKey: CommunityKey }> = [
  { value: "room_access", labelKey: "benefit.room_access" },
  { value: "discount", labelKey: "benefit.discount" },
  { value: "early_access", labelKey: "benefit.early_access" },
  { value: "fee_discount", labelKey: "benefit.fee_discount" },
  { value: "drop_priority", labelKey: "benefit.drop_priority" },
  { value: "ticket_priority", labelKey: "benefit.ticket_priority" },
  { value: "remix_eligibility", labelKey: "benefit.remix_eligibility" },
];

const BENEFIT_TEMPLATE_OPTIONS: Array<{ value: BenefitTemplate; labelKey: CommunityKey }> = [
  { value: "artist_holders", labelKey: "audience.artistHolders" },
  { value: "moment_collectors", labelKey: "audience.momentCollectors" },
  { value: "campaign_supporters", labelKey: "audience.campaignSupporters" },
  { value: "collector_badge", labelKey: "audience.collectorBadge" },
  { value: "holder_role", labelKey: "audience.holderRole" },
];

export function sortArtistCommunityRooms(rooms: CommunityArtistRoom[]) {
  const order: Record<string, number> = {
    artist_public: 0,
    artist_holder: 1,
  };
  return [...rooms].sort((a, b) => {
    const orderA = order[a.roomType] ?? 99;
    const orderB = order[b.roomType] ?? 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.title.localeCompare(b.title);
  });
}

export function isJoinedRoom(room: CommunityArtistRoom | null | undefined) {
  return room?.membership?.status === "active";
}

export function roomAccessCopy(room: CommunityArtistRoom, authenticated: boolean, t: Translator<"Community">): RoomActionState {
  if (room.status !== "active") {
    return {
      label: t("access.pausedLabel"),
      disabled: true,
      reason: t("access.pausedReason"),
    };
  }

  if (isJoinedRoom(room)) {
    return {
      label: t("access.joinedLabel"),
      disabled: false,
      reason: t("access.joinedReason"),
    };
  }

  if (!authenticated) {
    return {
      label: t("access.connectLabel"),
      disabled: true,
      reason: room.roomType === "artist_holder"
        ? t("access.connectHolderReason")
        : t("access.connectReason"),
    };
  }

  if (room.roomType === "artist_holder" && !room.access.joinable) {
    return {
      label: t("access.holderRequired"),
      disabled: true,
      reason: roomAccessLockedReason("holder", t),
    };
  }

  return {
    label: room.roomType === "artist_holder" ? t("access.joinHolder") : t("access.join"),
    disabled: false,
    reason: room.roomType === "artist_holder"
      ? t("access.holderReason")
      : t("access.openReason"),
  };
}

function shortUserId(userId: string) {
  return userId.length > 14 ? `${userId.slice(0, 8)}...${userId.slice(-4)}` : userId;
}

function roomKindLabel(room: CommunityArtistRoom, t: Translator<"Community">) {
  if (room.roomType === "artist_holder") return t("kind.holder");
  if (room.roomType === "artist_public") return t("kind.public");
  return t("kind.community");
}

function benefitTypeLabel(type: string, t: Translator<"Community">) {
  const key = BENEFIT_TYPE_OPTIONS.find((option) => option.value === type)?.labelKey;
  return key ? t(key) : type.replace(/_/g, " ");
}

function benefitStatusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function discordBridgeSummary(bridge: CommunityDiscordBridge | null, t: Translator<"Community">) {
  if (bridge?.status === "connected") {
    return t("discord.connectedTo", { serverName: bridge.serverName ?? "Discord", isChannelName: (bridge.channelName) ? "yes" : "no", channelName: bridge.channelName ?? "" });
  }
  if (bridge?.status === "failed") {
    return t("discord.lastFailed", { lastFailureReason: bridge.lastFailureReason ?? t("discord.unknownError") });
  }
  return t("discord.connectHint");
}

export function discordBridgeActionLabel(bridge: CommunityDiscordBridge | null, t: Translator<"Community">) {
  return bridge?.status === "connected" || bridge?.status === "failed"
    ? t("discord.update")
    : t("discord.connect");
}

export function discordBridgeStatusLabel(bridge: CommunityDiscordBridge | null, t: Translator<"Community">) {
  if (bridge?.status === "connected") return t("discord.connected");
  if (bridge?.status === "failed") return t("discord.actionNeeded");
  return t("discord.notConnected");
}

export function ArtistCommunityTab({ artistId, artist }: ArtistCommunityTabProps) {
  const t = useTranslations("Community");
  const { token, status, userId, role } = useAuth();
  const authenticated = status === "authenticated" && Boolean(token);
  const canManage = Boolean(
    authenticated && (
      artist?.userId === userId ||
      role === "admin" ||
      role === "operator"
    ),
  );

  const [roomsState, setRoomsState] = useState<CommunityArtistRoomsResponse | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [announcementDraft, setAnnouncementDraft] = useState("");
  const [reportingMessageId, setReportingMessageId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState(t("reportReason"));
  const [discordBridge, setDiscordBridge] = useState<CommunityDiscordBridge | null>(null);
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState("");
  const [discordInviteUrl, setDiscordInviteUrl] = useState("");
  const [discordServerName, setDiscordServerName] = useState("");
  const [discordChannelName, setDiscordChannelName] = useState("");
  const [discordPublicLinkEnabled, setDiscordPublicLinkEnabled] = useState(false);
  const [discordMirrorEnabled, setDiscordMirrorEnabled] = useState(true);
  const [benefitRules, setBenefitRules] = useState<CommunityBenefitRule[]>([]);
  const [benefitTitle, setBenefitTitle] = useState("");
  const [benefitDescription, setBenefitDescription] = useState("");
  const [benefitType, setBenefitType] = useState<CommunityBenefitType>("room_access");
  const [benefitTemplate, setBenefitTemplate] = useState<BenefitTemplate>("artist_holders");
  const [benefitStatus, setBenefitStatus] = useState<"draft" | "active">("draft");
  const [benefitCampaignId, setBenefitCampaignId] = useState("");
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingBenefitRules, setLoadingBenefitRules] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null);

  const rooms = useMemo(() => sortArtistCommunityRooms(roomsState?.rooms ?? []), [roomsState]);
  const activeRoom = rooms.find((room) => room.id === activeRoomId) ?? rooms[0] ?? null;
  const activeMessageRoomId = activeRoom?.id ?? null;
  const canReadActiveRoom = Boolean(activeRoom && (canManage || isJoinedRoom(activeRoom)));
  const publicDiscord = roomsState?.discord ?? null;
  const canSaveDiscordBridge = Boolean(discordWebhookUrl.trim() || discordBridge?.webhookUrlMasked);
  const failedDiscordAttempts = (discordBridge?.recentAttempts ?? [])
    .filter((attempt) => attempt.status === "failed")
    .slice(0, 3);
  const canCreateBenefitRule = Boolean(
    benefitTitle.trim() &&
    (benefitTemplate !== "campaign_supporters" || benefitCampaignId.trim()),
  );

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true);
    setNotice(null);
    try {
      const response = await listArtistCommunityRooms(artistId, token);
      const sorted = sortArtistCommunityRooms(response.rooms);
      setRoomsState(response);
      setActiveRoomId((current) => current && sorted.some((room) => room.id === current)
        ? current
        : sorted[0]?.id ?? null);
    } catch (error) {
      setRoomsState(null);
      setNotice({
        type: "error",
        message: error instanceof Error ? error.message : t("artist.loadRoomsFailed"),
      });
    } finally {
      setLoadingRooms(false);
    }
  }, [artistId, token, t]);

  const loadDiscordBridge = useCallback(async () => {
    if (!token || !canManage) {
      setDiscordBridge(null);
      return;
    }
    try {
      const response = await getArtistDiscordBridge(token, artistId);
      setDiscordBridge(response.bridge);
      if (response.bridge) {
        setDiscordInviteUrl(response.bridge.inviteUrl ?? "");
        setDiscordServerName(response.bridge.serverName ?? "");
        setDiscordChannelName(response.bridge.channelName ?? "");
        setDiscordPublicLinkEnabled(response.bridge.publicLinkEnabled);
        setDiscordMirrorEnabled(Boolean(response.bridge.announcementMirrorEnabled));
      }
    } catch (error) {
      setNotice({
        type: "error",
        message: error instanceof Error ? error.message : t("artist.loadDiscordFailed"),
      });
    }
  }, [artistId, canManage, token, t]);

  const loadBenefitRules = useCallback(async () => {
    if (!token || !canManage) {
      setBenefitRules([]);
      return;
    }
    setLoadingBenefitRules(true);
    try {
      const response = await listArtistBenefitRules(token, artistId);
      setBenefitRules(response.rules);
    } catch (error) {
      setNotice({
        type: "error",
        message: error instanceof Error ? error.message : t("artist.loadBenefitsFailed"),
      });
    } finally {
      setLoadingBenefitRules(false);
    }
  }, [artistId, canManage, token, t]);

  const loadMessages = useCallback(async (roomId: string) => {
    if (!token) return;
    setLoadingMessages(true);
    try {
      const response = await listCommunityRoomMessages(token, roomId);
      setMessages(response.messages);
    } catch (error) {
      setMessages([]);
      setNotice({
        type: "info",
        message: error instanceof Error ? error.message : t("artist.joinToRead"),
      });
    } finally {
      setLoadingMessages(false);
    }
  }, [token, t]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    void loadDiscordBridge();
  }, [loadDiscordBridge]);

  useEffect(() => {
    void loadBenefitRules();
  }, [loadBenefitRules]);

  useEffect(() => {
    void recordProductAnalytics(token, "community.artist_tab_viewed", {
      subjectType: "artist",
      subjectId: artistId,
      payload: { artistId },
    });
  }, [artistId, token]);

  useEffect(() => {
    setMessages([]);
    if (activeMessageRoomId && canReadActiveRoom) {
      void loadMessages(activeMessageRoomId);
    }
  }, [activeMessageRoomId, canReadActiveRoom, loadMessages]);

  async function runAction(key: string, action: () => Promise<void>) {
    setBusyKey(key);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setNotice({
        type: "error",
        message: error instanceof Error ? error.message : t("artist.actionFailed"),
      });
    } finally {
      setBusyKey(null);
    }
  }

  const handleEnable = () => {
    if (!token) return;
    void runAction("enable", async () => {
      const response = await enableArtistCommunity(token, artistId);
      setRoomsState(response);
      setActiveRoomId(sortArtistCommunityRooms(response.rooms)[0]?.id ?? null);
      setNotice({ type: "success", message: t("artist.roomsLive") });
    });
  };

  const handleJoin = (room: CommunityArtistRoom) => {
    if (!token) return;
    void recordProductAnalytics(token, "community.room_join_clicked", {
      subjectType: "community_room",
      subjectId: room.id,
      payload: { artistId, roomId: room.id, roomType: room.roomType },
    });
    void runAction(`join-${room.id}`, async () => {
      const response = await joinCommunityRoom(token, room.id);
      setRoomsState((current) => current
        ? {
            ...current,
            rooms: current.rooms.map((item) => item.id === room.id ? response.room : item),
          }
        : current);
      setNotice({ type: "success", message: t("artist.joined", { title: room.title }) });
      await loadMessages(room.id);
    });
  };

  const handleLeave = (room: CommunityArtistRoom) => {
    if (!token) return;
    void runAction(`leave-${room.id}`, async () => {
      const response = await leaveCommunityRoom(token, room.id);
      setRoomsState((current) => current
        ? {
            ...current,
            rooms: current.rooms.map((item) => item.id === room.id
              ? { ...item, membership: response.membership }
              : item),
          }
        : current);
      setMessages([]);
      setNotice({ type: "success", message: t("artist.left", { title: room.title }) });
    });
  };

  const handlePost = (messageType: "message" | "announcement") => {
    if (!token || !activeRoom) return;
    const body = messageType === "announcement" ? announcementDraft.trim() : draft.trim();
    if (!body) return;
    void runAction(`${messageType}-${activeRoom.id}`, async () => {
      const response = await createCommunityRoomMessage(token, activeRoom.id, { body, messageType });
      setMessages((current) => [...current, response.message]);
      if (messageType === "announcement") {
        setAnnouncementDraft("");
      } else {
        setDraft("");
      }
    });
  };

  const handleConnectDiscord = () => {
    if (!token || !canManage) return;
    void runAction("discord-connect", async () => {
      const response = await connectArtistDiscordBridge(token, artistId, {
        webhookUrl: discordWebhookUrl,
        inviteUrl: discordInviteUrl,
        serverName: discordServerName,
        channelName: discordChannelName,
        publicLinkEnabled: discordPublicLinkEnabled,
        announcementMirrorEnabled: discordMirrorEnabled,
      });
      setDiscordBridge(response.bridge);
      setDiscordWebhookUrl("");
      setNotice({ type: "success", message: t("discord.toastConnected") });
      await loadRooms();
    });
  };

  const handleTestDiscord = () => {
    if (!token || !canManage) return;
    void runAction("discord-test", async () => {
      const response = await testArtistDiscordBridge(token, artistId);
      setDiscordBridge(response.bridge);
      setNotice({
        type: response.ok ? "success" : "error",
        message: response.ok ? t("discord.testSent") : response.attempt.errorReason ?? t("discord.testFailed"),
      });
    });
  };

  const handleDisconnectDiscord = () => {
    if (!token || !canManage) return;
    void runAction("discord-disconnect", async () => {
      const response = await disconnectArtistDiscordBridge(token, artistId);
      setDiscordBridge(response.bridge);
      setDiscordWebhookUrl("");
      setNotice({ type: "success", message: t("discord.disconnected") });
      await loadRooms();
    });
  };

  const handleRetryDiscord = (attemptId: string) => {
    if (!token || !canManage) return;
    void runAction(`discord-retry-${attemptId}`, async () => {
      const response = await retryArtistDiscordAttempt(token, artistId, attemptId);
      setNotice({
        type: response.ok ? "success" : "error",
        message: response.ok ? t("discord.retryDone") : response.attempt.errorReason ?? t("discord.retryFailed"),
      });
      await loadDiscordBridge();
    });
  };

  const handleCreateBenefitRule = () => {
    if (!token || !canManage) return;
    void runAction("benefit-create", async () => {
      const eligibilityPolicy = benefitTemplate === "campaign_supporters"
        ? { type: "campaign_support", campaignId: benefitCampaignId.trim(), minStatus: "confirmed" }
        : benefitTemplate === "collector_badge"
          ? { type: "badge", badgeType: "collector", sourceType: "artist", sourceId: artistId }
          : benefitTemplate === "holder_role"
            ? { type: "role", roleType: "holder", scopeType: "artist", scopeId: artistId }
            : benefitTemplate === "moment_collectors"
              ? { type: "moment", artistId, requirement: "any" }
              : { type: "ownership", assetType: "stem_nft", artistId };
      const response = await createArtistBenefitRule(token, artistId, {
        title: benefitTitle.trim(),
        description: benefitDescription.trim() || undefined,
        benefitType,
        status: benefitStatus,
        eligibilityPolicy,
        redemptionPolicy: { singleUse: true, settlementType: "none" },
      });
      setBenefitRules((current) => [response.rule, ...current]);
      setBenefitTitle("");
      setBenefitDescription("");
      setBenefitCampaignId("");
      setNotice({ type: "success", message: t("rules.created") });
    });
  };

  const handlePauseBenefitRule = (rule: CommunityBenefitRule) => {
    if (!token || !canManage) return;
    void runAction(`benefit-pause-${rule.id}`, async () => {
      const response = await pauseArtistBenefitRule(token, artistId, rule.id);
      setBenefitRules((current) => current.map((item) => item.id === rule.id ? response.rule : item));
      setNotice({ type: "success", message: t("rules.paused") });
    });
  };

  const handleExpireBenefitRule = (rule: CommunityBenefitRule) => {
    if (!token || !canManage) return;
    void runAction(`benefit-expire-${rule.id}`, async () => {
      const response = await expireArtistBenefitRule(token, artistId, rule.id);
      setBenefitRules((current) => current.map((item) => item.id === rule.id ? response.rule : item));
      setNotice({ type: "success", message: t("rules.expired") });
    });
  };

  const handleReport = (message: CommunityMessage) => {
    if (!token || !reportReason.trim()) return;
    void runAction(`report-${message.id}`, async () => {
      await reportCommunityMessage(token, message.id, reportReason.trim());
      setReportingMessageId(null);
      setReportReason(t("reportReason"));
      setNotice({ type: "success", message: t("msg.reportSent") });
    });
  };

  const handleDelete = (message: CommunityMessage) => {
    if (!token) return;
    void runAction(`delete-${message.id}`, async () => {
      await deleteCommunityMessage(token, message.id);
      setMessages((current) => current.filter((item) => item.id !== message.id));
      setNotice({ type: "success", message: t("msg.removed") });
    });
  };

  const handleModerate = (message: CommunityMessage, action: "remove" | "ban") => {
    if (!token || !activeRoom || !message.authorId) return;
    const authorId = message.authorId;
    void runAction(`${action}-${authorId}`, async () => {
      await moderateCommunityRoomMember(token, activeRoom.id, authorId, action);
      setNotice({ type: "success", message: action === "ban" ? t("artist.memberBanned") : t("artist.memberRemoved") });
    });
  };

  return (
    <section className="artist-community" aria-label={t("artist.aria")}>
      <div className="artist-community__header">
        <div>
          <span className="artist-label">{t("artist.eyebrow")}</span>
          <h2>{t("artist.roomsOf", { displayName: artist?.displayName ?? roomsState?.artist.displayName ?? t("artist.fallbackName") })}</h2>
          <p>{t("artist.lead")}</p>
        </div>
        <div className="artist-community__header-actions">
          <Button variant="ghost" onClick={loadRooms} disabled={loadingRooms}>
            {t("artist.refresh")}
          </Button>
          {canManage && rooms.length === 0 ? (
            <Button onClick={handleEnable} disabled={busyKey === "enable"}>
              {t("artist.enableRooms")}
            </Button>
          ) : null}
        </div>
      </div>

      {notice ? (
        <div className={`artist-community__notice artist-community__notice--${notice.type}`}>
          {notice.message}
        </div>
      ) : null}

      {publicDiscord?.inviteUrl ? (
        <div className="artist-community__notice artist-community__notice--info">
          {t.rich("discord.official", { serverName: publicDiscord.serverName ?? t("discord.joinServer"), link: (chunks) => <a href={publicDiscord.inviteUrl ?? undefined} target="_blank" rel="noreferrer">{chunks}</a> })}
        </div>
      ) : null}

      {canManage ? (
        <div className="artist-community-discord">
          <div className="artist-community-discord__head">
            <div>
              <span className="artist-community-discord__eyebrow">{t("discord.eyebrow")}</span>
              <strong>{t("discord.title")}</strong>
            </div>
            <span
              className={`artist-community-discord__badge artist-community-discord__badge--${discordBridge?.status ?? "disconnected"}`}
            >
              {discordBridgeStatusLabel(discordBridge, t)}
            </span>
          </div>
          <p className="artist-community-discord__summary">{discordBridgeSummary(discordBridge, t)}</p>

          <div className="artist-community-discord__fields">
            <div className="artist-community-discord__field artist-community-discord__field--wide">
              <label htmlFor="artist-discord-webhook">{t("discord.webhook")}</label>
              <input
                id="artist-discord-webhook"
                value={discordWebhookUrl}
                onChange={(event) => setDiscordWebhookUrl(event.target.value)}
                placeholder={discordBridge?.webhookUrlMasked ?? "https://discord.com/api/webhooks/..."}
              />
              <small className="artist-community-discord__hint">
                {discordBridge?.webhookUrlMasked
                  ? t("discord.webhookKeep")
                  : t("discord.webhookWriteOnly")}
              </small>
            </div>
            <div className="artist-community-discord__field artist-community-discord__field--wide">
              <label htmlFor="artist-discord-invite">{t("discord.invite")}</label>
              <input
                id="artist-discord-invite"
                value={discordInviteUrl}
                onChange={(event) => setDiscordInviteUrl(event.target.value)}
                placeholder="https://discord.gg/..."
              />
            </div>
            <div className="artist-community-discord__field">
              <label htmlFor="artist-discord-server">{t("discord.serverName")}</label>
              <input
                id="artist-discord-server"
                value={discordServerName}
                onChange={(event) => setDiscordServerName(event.target.value)}
                placeholder={t("discord.serverPlaceholder")}
              />
            </div>
            <div className="artist-community-discord__field">
              <label htmlFor="artist-discord-channel">{t("discord.channel")}</label>
              <input
                id="artist-discord-channel"
                value={discordChannelName}
                onChange={(event) => setDiscordChannelName(event.target.value)}
                placeholder="#announcements"
              />
            </div>
          </div>

          <div className="artist-community-discord__toggles">
            <label className="artist-community-discord__toggle">
              <input
                type="checkbox"
                checked={discordPublicLinkEnabled}
                onChange={(event) => setDiscordPublicLinkEnabled(event.target.checked)}
              />
              <span>
                <strong>{t("discord.showLink")}</strong>
                <small>{t("discord.showLinkHint")}</small>
              </span>
            </label>
            <label className="artist-community-discord__toggle">
              <input
                type="checkbox"
                checked={discordMirrorEnabled}
                onChange={(event) => setDiscordMirrorEnabled(event.target.checked)}
              />
              <span>
                <strong>{t("discord.mirror")}</strong>
                <small>{t("discord.mirrorHint")}</small>
              </span>
            </label>
          </div>

          <div className="artist-community-discord__actions">
            <Button onClick={handleConnectDiscord} disabled={!canSaveDiscordBridge || busyKey === "discord-connect"}>
              {discordBridgeActionLabel(discordBridge, t)}
            </Button>
            <Button variant="ghost" onClick={handleTestDiscord} disabled={!discordBridge || busyKey === "discord-test"}>
              {t("discord.test")}
            </Button>
            <Button variant="ghost" onClick={handleDisconnectDiscord} disabled={!discordBridge || busyKey === "discord-disconnect"}>
              {t("discord.disconnect")}
            </Button>
          </div>

          {failedDiscordAttempts.length ? (
            <div className="artist-community-discord__retries" aria-label={t("discord.retryQueue")}>
              <span className="artist-community-discord__eyebrow">{t("discord.failedSyncs")}</span>
              {failedDiscordAttempts.map((attempt) => (
                <div key={attempt.id} className="artist-community-discord__retry">
                  <span>
                    {attempt.action}: {attempt.errorReason ?? t("discord.failed")}
                  </span>
                  <Button
                    variant="ghost"
                    onClick={() => handleRetryDiscord(attempt.id)}
                    disabled={busyKey === `discord-retry-${attempt.id}`}
                  >
                    {t("discord.retry")}
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {canManage ? (
        <div className="artist-community-benefits">
          <div className="artist-community-benefits__head">
            <div>
              <span className="artist-community-discord__eyebrow">{t("rules.eyebrow")}</span>
              <strong>{t("rules.title")}</strong>
            </div>
            <Button variant="ghost" onClick={loadBenefitRules} disabled={loadingBenefitRules}>
              {t("artist.refresh")}
            </Button>
          </div>

          <div className="artist-community-benefits__grid">
            <div className="artist-community-benefits__form">
              <div className="artist-community-discord__field artist-community-discord__field--wide">
                <label htmlFor="artist-benefit-title">{t("rules.fieldTitle")}</label>
                <input
                  id="artist-benefit-title"
                  value={benefitTitle}
                  onChange={(event) => setBenefitTitle(event.target.value)}
                  placeholder={t("rules.titlePlaceholder")}
                />
              </div>
              <div className="artist-community-discord__field artist-community-discord__field--wide">
                <label htmlFor="artist-benefit-description">{t("rules.description")}</label>
                <input
                  id="artist-benefit-description"
                  value={benefitDescription}
                  onChange={(event) => setBenefitDescription(event.target.value)}
                  placeholder={t("rules.descriptionPlaceholder")}
                />
              </div>
              <div className="artist-community-discord__field">
                <label htmlFor="artist-benefit-type">{t("rules.benefit")}</label>
                <select
                  id="artist-benefit-type"
                  value={benefitType}
                  onChange={(event) => setBenefitType(event.target.value as CommunityBenefitType)}
                >
                  {BENEFIT_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{t(option.labelKey)}</option>
                  ))}
                </select>
              </div>
              <div className="artist-community-discord__field">
                <label htmlFor="artist-benefit-template">{t("rules.audience")}</label>
                <select
                  id="artist-benefit-template"
                  value={benefitTemplate}
                  onChange={(event) => setBenefitTemplate(event.target.value as BenefitTemplate)}
                >
                  {BENEFIT_TEMPLATE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{t(option.labelKey)}</option>
                  ))}
                </select>
              </div>
              {benefitTemplate === "campaign_supporters" ? (
                <div className="artist-community-discord__field artist-community-discord__field--wide">
                  <label htmlFor="artist-benefit-campaign">{t("rules.campaignId")}</label>
                  <input
                    id="artist-benefit-campaign"
                    value={benefitCampaignId}
                    onChange={(event) => setBenefitCampaignId(event.target.value)}
                    placeholder={t("rules.campaignPlaceholder")}
                  />
                </div>
              ) : null}
              <div className="artist-community-discord__field">
                <label htmlFor="artist-benefit-status">{t("rules.status")}</label>
                <select
                  id="artist-benefit-status"
                  value={benefitStatus}
                  onChange={(event) => setBenefitStatus(event.target.value as "draft" | "active")}
                >
                  <option value="draft">{t("rules.draft")}</option>
                  <option value="active">{t("rules.active")}</option>
                </select>
              </div>
              <div className="artist-community-benefits__actions">
                <Button onClick={handleCreateBenefitRule} disabled={!canCreateBenefitRule || busyKey === "benefit-create"}>
                  {t("rules.create")}
                </Button>
              </div>
            </div>

            <div className="artist-community-benefits__list" aria-label={t("rules.title")}>
              {loadingBenefitRules ? (
                <div className="artist-community__empty">{t("rules.loading")}</div>
              ) : benefitRules.length === 0 ? (
                <div className="artist-community__empty">{t("rules.none")}</div>
              ) : (
                benefitRules.map((rule) => (
                  <article key={rule.id} className="artist-community-benefit-rule">
                    <div>
                      <span className={`artist-community-benefit-rule__status artist-community-benefit-rule__status--${rule.status}`}>
                        {benefitStatusLabel(rule.status)}
                      </span>
                      <strong>{rule.title}</strong>
                      <small>{benefitTypeLabel(rule.benefitType, t)} · {rule.eligibility.label}</small>
                    </div>
                    <div className="artist-community-benefit-rule__actions">
                      <Button
                        variant="ghost"
                        onClick={() => handlePauseBenefitRule(rule)}
                        disabled={rule.status === "paused" || rule.status === "expired" || busyKey === `benefit-pause-${rule.id}`}
                      >
                        {t("rules.pause")}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => handleExpireBenefitRule(rule)}
                        disabled={rule.status === "expired" || busyKey === `benefit-expire-${rule.id}`}
                      >
                        {t("rules.expire")}
                      </Button>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {loadingRooms ? (
        <div className="artist-community__empty">{t("artist.loadingRooms")}</div>
      ) : rooms.length === 0 ? (
        <div className="artist-community__empty">
          <strong>{t("artist.noRooms")}</strong>
          <p>{canManage ? t("artist.noRoomsOwner") : t("artist.noRoomsVisitor")}</p>
        </div>
      ) : (
        <div className="artist-community__layout">
          <div className="artist-community__rooms" aria-label={t("artist.roomsAria")}>
            {rooms.map((room) => {
              const action = roomAccessCopy(room, authenticated, t);
              const selected = activeRoom?.id === room.id;
              const joinedRoom = isJoinedRoom(room);
              return (
                <RoomCard
                  key={room.id}
                  className="room-card--artist"
                  accessModel={artistRoomAccessModel(room.roomType)}
                  accessLocked={!joinedRoom && action.disabled}
                  eyebrow={roomKindLabel(room, t)}
                  title={room.title}
                  selected={selected}
                  selectLabel={t("artist.openRoom", { title: room.title })}
                  onSelect={() => {
                    setActiveRoomId(room.id);
                    void recordProductAnalytics(token, "community.room_selected", {
                      subjectType: "community_room",
                      subjectId: room.id,
                      payload: { artistId, roomId: room.id, roomType: room.roomType },
                    });
                  }}
                  meta={
                    <>
                      <span>{room.status}</span>
                      <span>{joinedRoom ? room.membership?.role ?? t("artist.member") : action.label}</span>
                    </>
                  }
                  actions={
                    joinedRoom ? (
                      <Button variant="ghost" onClick={() => handleLeave(room)} disabled={busyKey === `leave-${room.id}`}>
                        {t("artist.leave")}
                      </Button>
                    ) : (
                      <Button
                        onClick={() => handleJoin(room)}
                        disabled={action.disabled || busyKey === `join-${room.id}`}
                      >
                        {action.label}
                      </Button>
                    )
                  }
                >
                  <small>{room.description ?? action.reason}</small>
                  {!joinedRoom ? <p className="artist-community-room__reason">{action.reason}</p> : null}
                </RoomCard>
              );
            })}
          </div>

          <div className="artist-community__conversation">
            {activeRoom ? (
              <>
                <div className="artist-community-conversation__header">
                  <div>
                    <span>{roomKindLabel(activeRoom, t)}</span>
                    <h3>{activeRoom.title}</h3>
                  </div>
                  <span>{activeRoom.status}</span>
                </div>

                {canManage ? (
                  <div className="artist-community-composer artist-community-composer--announcement">
                    <label htmlFor="artist-community-announcement">{t("artist.announcement")}</label>
                    <textarea
                      id="artist-community-announcement"
                      value={announcementDraft}
                      onChange={(event) => setAnnouncementDraft(event.target.value)}
                      placeholder={t("artist.announcementPlaceholder")}
                      rows={3}
                    />
                    <Button
                      onClick={() => handlePost("announcement")}
                      disabled={!announcementDraft.trim() || busyKey === `announcement-${activeRoom.id}`}
                    >
                      {t("artist.postAnnouncement")}
                    </Button>
                  </div>
                ) : null}

                {!authenticated ? (
                  <div className="artist-community__empty">
                    <strong>{t("artist.connectToEnter")}</strong>
                    <p>{t("artist.messagesGate")}</p>
                  </div>
                ) : !canReadActiveRoom ? (
                  <div className="artist-community__empty">
                    <strong>{roomAccessCopy(activeRoom, authenticated, t).label}</strong>
                    <p>{roomAccessCopy(activeRoom, authenticated, t).reason}</p>
                  </div>
                ) : (
                  <>
                    <div className="artist-community-messages" aria-live="polite">
                      {loadingMessages ? (
                        <p>{t("artist.loadingMessages")}</p>
                      ) : messages.length === 0 ? (
                        <div className="artist-community__chat-empty">
                          <span className="artist-community__chat-empty-icon" aria-hidden="true">
                            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                            </svg>
                          </span>
                          <strong>{t("artist.firstVoice")}</strong>
                          <p>{t("artist.firstVoiceBody")}</p>
                        </div>
                      ) : (
                        messages.map((message) => {
                          const ownMessage = Boolean(message.authorId && message.authorId === userId);
                          const isAnnouncement = message.messageType === "announcement";
                          const author = isAnnouncement
                            ? t("artist.announcement")
                            : message.authorLabel ?? (message.authorId ? shortUserId(message.authorId) : t("artist.memberAuthor"));
                          return (
                            <CommunityMessageItem
                              key={message.id}
                              message={message}
                              author={author}
                              removed={communityMessageRemoved(message)}
                              announcement={isAnnouncement}
                              canReport
                              canDelete={ownMessage || canManage}
                              canRemoveMember={canManage && !ownMessage && Boolean(message.authorId)}
                              canBan={canManage && !ownMessage && Boolean(message.authorId)}
                              onDelete={() => handleDelete(message)}
                              onStartReport={() => setReportingMessageId(message.id)}
                              onRemoveMember={() => handleModerate(message, "remove")}
                              onBan={() => handleModerate(message, "ban")}
                              reporting={reportingMessageId === message.id}
                              reportReason={reportReason}
                              reportBusy={busyKey === `report-${message.id}`}
                              onReportReasonChange={setReportReason}
                              onSubmitReport={() => handleReport(message)}
                              onCancelReport={() => setReportingMessageId(null)}
                            />
                          );
                        })
                      )}
                    </div>

                    {activeRoom.status === "active" ? (
                      <div className="artist-community-composer">
                        <label htmlFor="artist-community-message">{t("msg.label")}</label>
                        <textarea
                          id="artist-community-message"
                          value={draft}
                          onChange={(event) => setDraft(event.target.value)}
                          placeholder={t("artist.messagePlaceholder")}
                          rows={3}
                        />
                        <Button
                          onClick={() => handlePost("message")}
                          disabled={!draft.trim() || busyKey === `message-${activeRoom.id}`}
                        >
                          {t("msg.post")}
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}

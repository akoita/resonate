"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "../auth/AuthProvider";
import {
  createCommunityRoomMessage,
  listCommunityRoomMessages,
  type CommunityMessage,
} from "../../lib/api";
import { RoomCard } from "../community/RoomCard";
import { CampaignShare } from "./CampaignShare";
import { campaignRoomAccessModel, roomAccessLockedReason } from "../community/roomAccess";
import {
  createShowCampaignCommunityUpdate,
  getShowCampaignCommunity,
  joinShowCampaignCityDemand,
  joinShowCampaignCommunity,
  type Campaign,
  type ShowCampaignCommunityRoom,
} from "../../lib/shows";
import type { Translator } from "../../i18n/translator";
import { useKnownText } from "../../i18n/CatalogProvider";
import { activeLocale } from "../../i18n/format";

type Notice = { type: "success" | "error"; message: string } | null;

export function isCampaignSupporterRoomJoined(room?: ShowCampaignCommunityRoom | null) {
  return room?.membership?.status === "active";
}

export function isCityDemandRoomJoined(room?: ShowCampaignCommunityRoom | null) {
  return room?.membership?.status === "active";
}

export function campaignCommunityAction(
  room: ShowCampaignCommunityRoom | null | undefined,
  t: Translator<"ShowCommunity">,
  tCommunity: Translator<"Community">,
) {
  if (!room) return { label: t("action.loading"), disabled: true, reason: t("action.loadingReason") };
  if (isCampaignSupporterRoomJoined(room)) {
    return { label: t("action.joined"), disabled: true, reason: t("action.joinedReason") };
  }
  if (room.access?.joinable) {
    return { label: t("action.join"), disabled: false, reason: t("action.joinReason") };
  }
  if (room.access?.reason === "campaign_support_required") {
    return { label: t("action.required"), disabled: true, reason: roomAccessLockedReason("support", tCommunity) };
  }
  return { label: t("action.unavailable"), disabled: true, reason: t("action.unavailableReason") };
}

/**
 * #2128: posting campaign updates is authorized by campaign ownership, which only
 * the backend knows (`canPostCampaignUpdates`). There is no `artist` JWT role, so
 * the fallback for a response without the flag is admin/operator only.
 */
export function canPostCampaignUpdate(role: string | null, canPostCampaignUpdates?: boolean | null) {
  if (typeof canPostCampaignUpdates === "boolean") return canPostCampaignUpdates;
  return role === "admin" || role === "operator";
}

export function isCampaignSupporterRoomAvailable(campaign: Pick<Campaign, "campaignLevel" | "rawStatus">) {
  return campaign.campaignLevel === "active_escrow_campaign"
    && ["active", "funded", "booking_confirmed", "deposit_released"].includes(campaign.rawStatus);
}

export function isCityDemandAvailable(campaign: Pick<Campaign, "campaignLevel" | "rawStatus">) {
  if (campaign.campaignLevel === "signal") {
    return ["draft", "active", "funded", "booking_confirmed", "deposit_released"].includes(campaign.rawStatus);
  }
  return ["provisional_campaign", "active_escrow_campaign"].includes(campaign.campaignLevel)
    && ["active", "funded", "booking_confirmed", "deposit_released"].includes(campaign.rawStatus);
}

export function isCampaignCommunityAvailable(campaign: Pick<Campaign, "campaignLevel" | "rawStatus">) {
  return isCityDemandAvailable(campaign) || isCampaignSupporterRoomAvailable(campaign);
}

export function CampaignCommunityPanel({ campaign }: { campaign: Campaign }) {
  const say = useKnownText();
  const t = useTranslations("ShowCommunity");
  const tCommunity = useTranslations("Community");
  const { token, status, role, connect } = useAuth();
  const [supporterRoom, setSupporterRoom] = useState<ShowCampaignCommunityRoom | null>(null);
  const [cityDemandRoom, setCityDemandRoom] = useState<ShowCampaignCommunityRoom | null>(null);
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joiningCity, setJoiningCity] = useState(false);
  // #1916: a fan who just joined city demand is offered a tailored share.
  const [cityJustJoined, setCityJustJoined] = useState(false);
  const [posting, setPosting] = useState(false);
  const [messageBody, setMessageBody] = useState("");
  const [updateBody, setUpdateBody] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [canPostUpdates, setCanPostUpdates] = useState<boolean | null>(null);

  const joined = isCampaignSupporterRoomJoined(supporterRoom);
  const cityJoined = isCityDemandRoomJoined(cityDemandRoom);
  const action = campaignCommunityAction(supporterRoom, t, tCommunity);
  const updateAllowed = canPostCampaignUpdate(role, canPostUpdates);
  const campaignCommunityAvailable = isCampaignCommunityAvailable(campaign);
  const supporterRoomAvailable = isCampaignSupporterRoomAvailable(campaign);
  const cityDemandAvailable = isCityDemandAvailable(campaign);

  const campaignUpdates = useMemo(
    () => messages.filter((message) => message.messageType === "campaign_update"),
    [messages],
  );
  const supporterMessages = useMemo(
    () => messages.filter((message) => message.messageType !== "campaign_update"),
    [messages],
  );

  useEffect(() => {
    if (!token || !campaignCommunityAvailable) {
      setSupporterRoom(null);
      setCityDemandRoom(null);
      setMessages([]);
      setCanPostUpdates(null);
      return;
    }

    let active = true;
    setLoading(true);
    setNotice(null);
    getShowCampaignCommunity({ campaign, token })
      .then(async (community) => {
        if (!active) return;
        const nextSupporterRoom = community.rooms.find((candidate) => candidate.roomType === "show_campaign_supporter") ?? null;
        const nextCityDemandRoom = community.rooms.find((candidate) => candidate.roomType === "show_city_demand") ?? null;
        const nextCanPostUpdates = canPostCampaignUpdate(role, community.canPostCampaignUpdates);
        setSupporterRoom(nextSupporterRoom);
        setCityDemandRoom(nextCityDemandRoom);
        setCanPostUpdates(nextCanPostUpdates);
        if (nextSupporterRoom && (isCampaignSupporterRoomJoined(nextSupporterRoom) || nextCanPostUpdates)) {
          const response = await listCommunityRoomMessages(token, nextSupporterRoom.id);
          if (active) setMessages(response.messages);
        } else {
          setMessages([]);
        }
      })
      .catch((err) => {
        if (!active) return;
        setNotice({ type: "error", message: err instanceof Error ? err.message : t("loadFailed") });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [campaign, campaignCommunityAvailable, token, role, t]);

  async function refreshMessages(nextRoom = supporterRoom) {
    if (!token || !nextRoom || (!isCampaignSupporterRoomJoined(nextRoom) && !updateAllowed)) return;
    const response = await listCommunityRoomMessages(token, nextRoom.id);
    setMessages(response.messages);
  }

  async function joinRoom() {
    if (!token) {
      await connect();
      return;
    }
    setJoining(true);
    setNotice(null);
    try {
      const result = await joinShowCampaignCommunity({ campaign, token });
      setSupporterRoom(result.room);
      setNotice({ type: "success", message: t("joined") });
      await refreshMessages(result.room);
    } catch (err) {
      setNotice({ type: "error", message: err instanceof Error ? err.message : t("joinFailed") });
    } finally {
      setJoining(false);
    }
  }

  async function joinCityDemand() {
    if (!token) {
      await connect();
      return;
    }
    setJoiningCity(true);
    setNotice(null);
    try {
      const result = await joinShowCampaignCityDemand({ campaign, token });
      setCityDemandRoom(result.room);
      setNotice({ type: "success", message: t("cityJoined", { city: campaign.city }) });
      setCityJustJoined(true);
    } catch (err) {
      setNotice({ type: "error", message: err instanceof Error ? err.message : t("cityFailed") });
    } finally {
      setJoiningCity(false);
    }
  }

  async function postMessage(messageType: "message" | "campaign_update") {
    if (!token || !supporterRoom) return;
    const body = (messageType === "campaign_update" ? updateBody : messageBody).trim();
    if (!body) return;
    setPosting(true);
    setNotice(null);
    try {
      const result = messageType === "campaign_update"
        ? await createShowCampaignCommunityUpdate({ campaign, token, body })
        : await createCommunityRoomMessage(token, supporterRoom.id, { body, messageType: "message" });
      setMessages((current) => [...current, result.message]);
      if (messageType === "campaign_update") setUpdateBody("");
      else setMessageBody("");
    } catch (err) {
      setNotice({ type: "error", message: err instanceof Error ? err.message : t("postFailed") });
    } finally {
      setPosting(false);
    }
  }

  if (!campaignCommunityAvailable) {
    return null;
  }

  return (
    <section className="show-community" aria-label={t("title")}>
      <div className="show-community__header">
        <div>
          <span className="shows-home-section__kicker">{t("title")}</span>
          <h2 className="shows-home-section__title">{t("fansIn", { city: campaign.city })}</h2>
        </div>
        {/* Refresh only matters once there is a room to read. */}
        {supporterRoom && (joined || updateAllowed) ? (
          <button
            type="button"
            className="show-community__refresh"
            onClick={() => void refreshMessages()}
            disabled={loading}
          >
            {t("refresh")}
          </button>
        ) : null}
      </div>

      {notice ? (
        <p className={`show-community__notice show-community__notice--${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
          {say(notice.message)}
        </p>
      ) : null}

      {status !== "authenticated" ? (
        <div className="show-community__locked">
          <strong>{t("signInTitle")}</strong>
          <p>{t("signInBody", { city: campaign.city })}</p>
          <button type="button" onClick={() => void connect()}>
            {t("signIn")}
          </button>
        </div>
      ) : (
        <div className="show-community__grid">
          {cityDemandAvailable ? (
            <RoomCard
              className="room-card--campaign show-community__room--city"
              accessModel={campaignRoomAccessModel("show_city_demand")}
              eyebrow={t("cityEyebrow")}
              title={cityDemandRoom?.title ?? t("cityTitle", { city: campaign.city })}
              // The button carries the action; the meta only confirms a join.
              meta={cityJoined ? <span>{t("youreIn")}</span> : undefined}
              actions={!cityJoined ? (
                <button
                  type="button"
                  onClick={() => void joinCityDemand()}
                  disabled={joiningCity || !cityDemandRoom?.access?.joinable}
                >
                  {joiningCity ? t("joining") : t("wouldCome", { city: campaign.city })}
                </button>
              ) : null}
            >
              <p>
                {loading
                  ? t("cityChecking")
                  : t("cityBody", { city: campaign.city })}
              </p>
              {cityJustJoined && cityJoined ? (
                <CampaignShare
                  campaign={campaign}
                  trigger="after_signal"
                  label={t("bringFans")}
                  className="show-share--prompt"
                />
              ) : null}
            </RoomCard>
          ) : null}

          {supporterRoomAvailable ? (
            <RoomCard
              className="room-card--campaign"
              accessModel={campaignRoomAccessModel("show_campaign_supporter")}
              accessLocked={!joined && action.disabled}
              eyebrow={t("roomEyebrow")}
              title={supporterRoom?.title ?? t("roomTitle")}
              meta={joined ? <span>{t("accessActive")}</span> : undefined}
              actions={!joined ? (
                <button
                  type="button"
                  onClick={() => void joinRoom()}
                  disabled={joining || action.disabled}
                >
                  {joining ? t("joining") : action.label}
                </button>
              ) : null}
            >
              <p>{loading ? t("checking") : action.reason}</p>
            </RoomCard>
          ) : null}

          {supporterRoomAvailable ? (
            <article className="show-community__updates">
              <div className="show-community__subhead">
                <span>{t("updates")}</span>
                <strong>{campaignUpdates.length}</strong>
              </div>
              {campaignUpdates.length ? (
                <div className="show-community__messages">
                  {campaignUpdates.map((message) => (
                    <MessageLine key={message.id} message={message} />
                  ))}
                </div>
              ) : (
                <p className="show-community__empty">{t("noUpdates")}</p>
              )}

              {updateAllowed ? (
                <div className="show-community__composer">
                  <textarea
                    value={updateBody}
                    onChange={(event) => setUpdateBody(event.target.value)}
                    placeholder={t("updatePlaceholder")}
                    rows={3}
                  />
                  <button type="button" onClick={() => void postMessage("campaign_update")} disabled={posting || !updateBody.trim()}>
                    {t("postUpdate")}
                  </button>
                </div>
              ) : null}
            </article>
          ) : null}

          {joined && supporterRoomAvailable ? (
            <article className="show-community__chat">
              <div className="show-community__subhead">
                <span>{t("messages")}</span>
                <strong>{supporterMessages.length}</strong>
              </div>
              {supporterMessages.length ? (
                <div className="show-community__messages">
                  {supporterMessages.map((message) => (
                    <MessageLine key={message.id} message={message} />
                  ))}
                </div>
              ) : (
                <p className="show-community__empty">{t("noMessages")}</p>
              )}
              <div className="show-community__composer">
                <textarea
                  value={messageBody}
                  onChange={(event) => setMessageBody(event.target.value)}
                  placeholder={t("messagePlaceholder")}
                  rows={3}
                />
                <button
                  type="button"
                  onClick={() => void postMessage("message")}
                  disabled={posting || !messageBody.trim()}
                >
                  {t("send")}
                </button>
              </div>
            </article>
          ) : null}
        </div>
      )}
    </section>
  );
}

function MessageLine({ message }: { message: CommunityMessage }) {
  return (
    <article className={`show-community-message show-community-message--${message.messageType}`}>
      <p>{message.body}</p>
      <span>{new Date(message.createdAt).toLocaleString(activeLocale())}</span>
    </article>
  );
}

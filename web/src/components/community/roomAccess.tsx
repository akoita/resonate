"use client";

import { useTranslations } from "next-intl";
import type { Translator } from "../../i18n/translator";

type CommunityKey = Parameters<Translator<"Community">>[0];

/**
 * Shared access vocabulary for every community room (listener cohorts, artist
 * public/holder rooms, campaign supporter/city rooms).
 *
 * Before this, each surface invented its own gating words — "Community matching
 * is off", "Holder access required", "Support required". They map onto the same
 * four access models, so this is the single source of truth for the badge and
 * the calm, privacy-forward locked reason shown to a viewer who cannot yet join.
 */

export type RoomAccessModel = "open" | "consent" | "holder" | "support";

const MODEL_LABEL: Record<RoomAccessModel, CommunityKey> = {
  open: "accessKind.open",
  consent: "accessKind.consent",
  holder: "accessKind.holder",
  support: "accessKind.support",
};

const LOCKED_REASON: Record<RoomAccessModel, CommunityKey> = {
  open: "accessHint.open",
  consent: "accessHint.consent",
  holder: "accessHint.holder",
  support: "accessHint.support",
};

export function roomAccessModelLabel(model: RoomAccessModel, t: Translator<"Community">) {
  return t(MODEL_LABEL[model]);
}

export function roomAccessLockedReason(model: RoomAccessModel, t: Translator<"Community">) {
  return t(LOCKED_REASON[model]);
}

/** Classify an artist room (`artist_public` | `artist_holder`) into an access model. */
export function artistRoomAccessModel(roomType: string): RoomAccessModel {
  return roomType === "artist_holder" ? "holder" : "open";
}

/** Classify a campaign room (`show_campaign_supporter` | `show_city_demand`) into an access model. */
export function campaignRoomAccessModel(roomType: string): RoomAccessModel {
  return roomType === "show_campaign_supporter" ? "support" : "open";
}

export function RoomAccessBadge({ model, locked = false }: { model: RoomAccessModel; locked?: boolean }) {
  const t = useTranslations("Community");
  return (
    <span
      className={`room-access-badge room-access-badge--${model}${locked ? " is-locked" : ""}`}
      title={roomAccessLockedReason(model, t)}
    >
      {roomAccessModelLabel(model, t)}
    </span>
  );
}

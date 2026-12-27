import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import {
  ACTIVE_CAMPAIGN_SUPPORT_CAMPAIGN_STATUSES,
  ACTIVE_CAMPAIGN_SUPPORT_PLEDGE_STATUSES,
} from "../community/community_eligibility.service";

/**
 * Who may claim a FREE moment (#3144). A moment is proof of fandom, so an
 * artist can reserve one for fans who earned it:
 *
 *   - `open`: any signed-in fan (the default, and the only rule a priced
 *     moment can carry: an earned moment is never sold).
 *   - `track_listeners`: a counted play of the drop's track.
 *   - `release_listeners`: a counted play of every track on the release.
 *   - `show_supporters`: a confirmed pledge on one of the artist's Shows.
 *
 * One counted play is enough and more plays earn nothing more, so no rule
 * rewards looping. A play an outside assistant started never counts here.
 */
export const PUNCHLINE_CLAIM_RULES = [
  "open",
  "track_listeners",
  "release_listeners",
  "show_supporters",
] as const;

export type PunchlineClaimRule = (typeof PUNCHLINE_CLAIM_RULES)[number];

export const PUNCHLINE_DEFAULT_CLAIM_RULE: PunchlineClaimRule = "open";

export function isPunchlineClaimRule(value: unknown): value is PunchlineClaimRule {
  return (
    typeof value === "string" &&
    (PUNCHLINE_CLAIM_RULES as readonly string[]).includes(value)
  );
}

/** A stored rule read back. Null for a value this version does not know, which callers treat as closed. */
export function readClaimRule(value: unknown): PunchlineClaimRule | null {
  return isPunchlineClaimRule(value) ? value : null;
}

/** Plain reason shown to a fan who has not earned the moment yet. */
export const PUNCHLINE_CLAIM_RULE_NOT_EARNED_MESSAGE: Record<
  Exclude<PunchlineClaimRule, "open">,
  string
> = {
  track_listeners: "This moment is for fans who listened to the track. Play it, then come back.",
  release_listeners:
    "This moment is for fans who listened to every track on the release. Play the rest, then come back.",
  show_supporters: "This moment is for fans who backed one of this artist's Shows.",
};

/** A play counts here when it was counted and a person, not an outside assistant, started it. */
const HUMAN_COUNTED_PLAY: Prisma.PlayRecordWhereInput = {
  counted: true,
  OR: [{ initiator: null }, { initiator: { not: "external_agent" } }],
};

export async function hasEarnedClaim(
  userId: string,
  rule: PunchlineClaimRule,
  drop: { trackId: string; artistId: string },
): Promise<boolean> {
  if (rule === "open") return true;

  if (rule === "track_listeners") {
    const play = await prisma.playRecord.findFirst({
      where: { listenerUserId: userId, trackId: drop.trackId, ...HUMAN_COUNTED_PLAY },
      select: { id: true },
    });
    return play !== null;
  }

  if (rule === "release_listeners") {
    const track = await prisma.track.findUnique({
      where: { id: drop.trackId },
      select: { releaseId: true },
    });
    if (!track) return false;
    const releaseTracks = await prisma.track.findMany({
      where: { releaseId: track.releaseId },
      select: { id: true },
    });
    if (releaseTracks.length === 0) return false;
    const played = await prisma.playRecord.findMany({
      where: {
        listenerUserId: userId,
        trackId: { in: releaseTracks.map((entry) => entry.id) },
        ...HUMAN_COUNTED_PLAY,
      },
      distinct: ["trackId"],
      select: { trackId: true },
    });
    return played.length >= releaseTracks.length;
  }

  // show_supporters
  const wallet = await prisma.wallet.findUnique({
    where: { userId },
    select: { address: true },
  });
  const pledgeOwner: Prisma.ShowPledgeWhereInput[] = [{ userId }];
  if (wallet?.address) {
    pledgeOwner.push({
      walletAddress: {
        equals: wallet.address.toLowerCase(),
        mode: Prisma.QueryMode.insensitive,
      },
    });
  }
  const pledge = await prisma.showPledge.findFirst({
    where: {
      status: { in: [...ACTIVE_CAMPAIGN_SUPPORT_PLEDGE_STATUSES] },
      OR: pledgeOwner,
      campaign: {
        artistId: drop.artistId,
        status: { in: ACTIVE_CAMPAIGN_SUPPORT_CAMPAIGN_STATUSES },
      },
    },
    select: { id: true },
  });
  return pledge !== null;
}

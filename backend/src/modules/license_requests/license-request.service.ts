import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { prisma } from "../../db/prisma";
import {
  FULLY_AI_NOT_PAID_REFUSAL,
  isEarningEligible,
} from "../catalog/ai-disclosure.policy";
import { PLAYABLE_TRACK_WHERE } from "../catalog/track-availability";
import { NoticeService } from "../notifications/notice.service";

/**
 * "Ask the artist" requests (ADR-LD-12 §5, #3133).
 *
 * Two uses of a song are not sold at a fixed price: business use (adverts,
 * films, branded content) and releasing a remix of it outside Resonate. For
 * both, the person writes to the artist: who they are, what the project is and
 * where it will be shown. The artist answers once, "open to it" or "no".
 *
 * A request is a message. It takes no payment and grants no licence: an
 * answer of "open to it" starts a conversation, and nothing on Resonate is
 * unlocked by it.
 */

export const LICENSE_REQUEST_KINDS = ["business_use", "release_outside"] as const;
export type LicenseRequestKind = (typeof LICENSE_REQUEST_KINDS)[number];

export const LICENSE_REQUEST_STATUSES = ["pending", "open", "declined"] as const;
export type LicenseRequestStatus = (typeof LICENSE_REQUEST_STATUSES)[number];

export const LICENSE_REQUEST_ANSWERS = ["open", "decline"] as const;
export type LicenseRequestAnswer = (typeof LICENSE_REQUEST_ANSWERS)[number];

export const LICENSE_REQUEST_NAME_MAX = 120;
export const LICENSE_REQUEST_PROJECT_MAX = 1000;
export const LICENSE_REQUEST_MEDIA_MAX = 300;
export const LICENSE_REQUEST_CONTACT_MAX = 200;
export const LICENSE_REQUEST_REPLY_MAX = 1000;
/** New requests one person may send in a day, across all artists. */
export const LICENSE_REQUEST_DAILY_LIMIT = 10;
/** Where both sides read requests and answers; the notices link here. */
export const LICENSE_REQUESTS_PATH = "/license-requests";

type AnsweringArtist = {
  id: string;
  displayName: string;
  userId: string | null;
  managementOwnerUserId: string | null;
};

const ARTIST_SELECT = {
  id: true,
  displayName: true,
  userId: true,
  managementOwnerUserId: true,
} as const;

const REQUEST_INCLUDE = {
  artist: { select: ARTIST_SELECT },
  track: { select: { id: true, title: true, releaseId: true } },
} as const;

export type LicenseRequestView = {
  id: string;
  kind: LicenseRequestKind;
  status: LicenseRequestStatus;
  requesterName: string;
  project: string;
  media: string | null;
  reply: string | null;
  createdAt: string;
  decidedAt: string | null;
  track: { id: string; title: string; releaseId: string };
  artist: { id: string; displayName: string };
};

/** What the artist sees: the request plus how to reach the person. */
export type IncomingLicenseRequest = LicenseRequestView & {
  contact: string | null;
};

/** The account that answers for an artist: the artist's own, else its manager. */
function answeringUserId(artist: AnsweringArtist): string | null {
  return artist.userId ?? artist.managementOwnerUserId ?? null;
}

function canAnswerFor(userId: string, artist: AnsweringArtist): boolean {
  return artist.userId === userId || (!artist.userId && artist.managementOwnerUserId === userId);
}

function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new BadRequestException(`${field} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new BadRequestException(`${field} must be at most ${max} characters`);
  }
  return trimmed;
}

function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new BadRequestException(`${field} must be text`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) {
    throw new BadRequestException(`${field} must be at most ${max} characters`);
  }
  return trimmed;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

type RequestRow = {
  id: string;
  kind: string;
  status: string;
  requesterName: string;
  project: string;
  media: string | null;
  contact: string | null;
  reply: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  track: { id: string; title: string; releaseId: string };
  artist: { id: string; displayName: string };
};

function toView(row: RequestRow): LicenseRequestView {
  return {
    id: row.id,
    kind: oneOf(row.kind, LICENSE_REQUEST_KINDS) ?? "business_use",
    status: oneOf(row.status, LICENSE_REQUEST_STATUSES) ?? "pending",
    requesterName: row.requesterName,
    project: row.project,
    media: row.media,
    reply: row.reply,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    track: { id: row.track.id, title: row.track.title, releaseId: row.track.releaseId },
    artist: { id: row.artist.id, displayName: row.artist.displayName },
  };
}

const KIND_NOTICE_TITLE: Record<LicenseRequestKind, string> = {
  business_use: "Someone asks to use your song in a project",
  release_outside: "Someone asks to release a remix of your song outside Resonate",
};

@Injectable()
export class LicenseRequestService {
  private readonly logger = new Logger(LicenseRequestService.name);

  constructor(@Optional() private readonly notices?: NoticeService) {}

  /** Send a request to the artist of a track. One open request per track and kind. */
  async create(
    userId: string,
    input: {
      trackId?: unknown;
      kind?: unknown;
      requesterName?: unknown;
      project?: unknown;
      media?: unknown;
      contact?: unknown;
    },
  ): Promise<LicenseRequestView> {
    const kind = oneOf(input.kind, LICENSE_REQUEST_KINDS);
    if (!kind) {
      throw new BadRequestException(`kind must be one of ${LICENSE_REQUEST_KINDS.join(", ")}`);
    }
    const trackId = requiredText(input.trackId, "trackId", 64);
    const requesterName = requiredText(input.requesterName, "requesterName", LICENSE_REQUEST_NAME_MAX);
    const project = requiredText(input.project, "project", LICENSE_REQUEST_PROJECT_MAX);
    const media = optionalText(input.media, "media", LICENSE_REQUEST_MEDIA_MAX);
    const contact = optionalText(input.contact, "contact", LICENSE_REQUEST_CONTACT_MAX);

    const track = await prisma.track.findFirst({
      where: { AND: [{ id: trackId }, PLAYABLE_TRACK_WHERE] },
      select: {
        id: true,
        aiDisclosureLevel: true,
        release: { select: { artist: { select: ARTIST_SELECT } } },
      },
    });
    const artist = track?.release?.artist;
    if (!track || !artist) throw new NotFoundException("Track not found");
    // Fully AI-generated music is never sold or licensed (ADR-BM-5), so there
    // is nothing to ask for.
    if (!isEarningEligible(track.aiDisclosureLevel)) {
      throw new ConflictException(FULLY_AI_NOT_PAID_REFUSAL);
    }
    if (canAnswerFor(userId, artist)) {
      throw new ForbiddenException({
        code: "own_track",
        message: "This is your own song: you do not need to ask.",
      });
    }
    if (!answeringUserId(artist)) {
      throw new ConflictException({
        code: "artist_unreachable",
        message: "This artist has no account on Resonate yet, so a request cannot reach them.",
      });
    }

    const pending = await prisma.licenseUseRequest.findFirst({
      where: { trackId: track.id, requesterUserId: userId, kind, status: "pending" },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictException({
        code: "already_asked",
        message: "You already asked the artist about this song. They have not answered yet.",
      });
    }
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const sentToday = await prisma.licenseUseRequest.count({
      where: { requesterUserId: userId, createdAt: { gte: since } },
    });
    if (sentToday >= LICENSE_REQUEST_DAILY_LIMIT) {
      throw new HttpException(
        {
          code: "daily_limit",
          message: `You can send ${LICENSE_REQUEST_DAILY_LIMIT} requests a day. Try again tomorrow.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const row = await prisma.licenseUseRequest.create({
      data: {
        trackId: track.id,
        artistId: artist.id,
        requesterUserId: userId,
        kind,
        requesterName,
        project,
        media,
        contact,
      },
      include: REQUEST_INCLUDE,
    });
    await this.notifyArtist(artist, kind, row.id);
    return toView(row);
  }

  /** Requests this person sent, newest first. */
  async listSent(userId: string): Promise<LicenseRequestView[]> {
    const rows = await prisma.licenseUseRequest.findMany({
      where: { requesterUserId: userId },
      include: REQUEST_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map(toView);
  }

  /** Requests for the artists this account answers for, newest first. */
  async listIncoming(userId: string, status?: string): Promise<IncomingLicenseRequest[]> {
    if (status && !oneOf(status, LICENSE_REQUEST_STATUSES)) {
      throw new BadRequestException(`status must be one of ${LICENSE_REQUEST_STATUSES.join(", ")}`);
    }
    const rows = await prisma.licenseUseRequest.findMany({
      where: {
        ...(status ? { status } : {}),
        artist: { OR: [{ userId }, { userId: null, managementOwnerUserId: userId }] },
      },
      include: REQUEST_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map((row) => ({ ...toView(row), contact: row.contact }));
  }

  /** How many requests wait on this account's answer. */
  async countPendingIncoming(userId: string): Promise<{ pending: number }> {
    const pending = await prisma.licenseUseRequest.count({
      where: {
        status: "pending",
        artist: { OR: [{ userId }, { userId: null, managementOwnerUserId: userId }] },
      },
    });
    return { pending };
  }

  /** The artist answers a pending request, once. */
  async answer(
    userId: string,
    requestId: string,
    input: { answer?: unknown; reply?: unknown },
  ): Promise<IncomingLicenseRequest> {
    const answer = oneOf(input.answer, LICENSE_REQUEST_ANSWERS);
    if (!answer) {
      throw new BadRequestException(`answer must be one of ${LICENSE_REQUEST_ANSWERS.join(", ")}`);
    }
    const reply = optionalText(input.reply, "reply", LICENSE_REQUEST_REPLY_MAX);
    const row = await prisma.licenseUseRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_INCLUDE,
    });
    // Not found and not yours look the same, so ids cannot be probed.
    if (!row || !canAnswerFor(userId, row.artist)) {
      throw new NotFoundException("Request not found");
    }
    const status: LicenseRequestStatus = answer === "open" ? "open" : "declined";
    const decidedAt = new Date();
    const updated = await prisma.licenseUseRequest.updateMany({
      where: { id: row.id, status: "pending" },
      data: { status, reply, decidedAt },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: "already_answered",
        message: "This request was already answered.",
      });
    }
    await this.notifyRequester(row.requesterUserId, row.artist.displayName, row.track.title, status, row.id);
    return { ...toView({ ...row, status, reply, decidedAt }), contact: row.contact };
  }

  private async notifyArtist(artist: AnsweringArtist, kind: LicenseRequestKind, requestId: string) {
    const recipient = answeringUserId(artist);
    if (!this.notices || !recipient) return;
    try {
      await this.notices.sendTargeted(
        {
          userIds: [recipient],
          category: "service",
          title: KIND_NOTICE_TITLE[kind],
          body:
            "Read who is asking and what the project is, then answer. "
            + "Nothing is sold or granted by a request: the terms and the price are yours to set.",
          link: LICENSE_REQUESTS_PATH,
        },
        { userId: "system:license-requests" },
        { dedupeKey: `license_request:${requestId}` },
      );
    } catch (error) {
      // The request stands; the artist also sees it on the requests page.
      this.logger.warn(`License request notice failed: ${(error as Error).message}`);
    }
  }

  private async notifyRequester(
    requesterUserId: string,
    artistName: string,
    trackTitle: string,
    status: LicenseRequestStatus,
    requestId: string,
  ) {
    if (!this.notices) return;
    const open = status === "open";
    try {
      await this.notices.sendTargeted(
        {
          userIds: [requesterUserId],
          category: "service",
          title: (open
            ? `${artistName} is open to your request`
            : `${artistName} declined your request`
          ).slice(0, 120),
          body: (open
            ? `About "${trackTitle}". Read the artist's answer. No licence is granted until you and the artist agree on the terms.`
            : `About "${trackTitle}". The song is not available for this use.`
          ).slice(0, 2000),
          link: LICENSE_REQUESTS_PATH,
        },
        { userId: "system:license-requests" },
        { dedupeKey: `license_request_answer:${requestId}` },
      );
    } catch (error) {
      this.logger.warn(`License request answer notice failed: ${(error as Error).message}`);
    }
  }
}

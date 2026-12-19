import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from "@nestjs/common";
import { EventBus } from "../shared/event_bus";
import { createPrismaClient } from "../../db/prisma_client";
import { Subscription } from "rxjs";
import {
  type ContractDisputeFiledEvent,
  type ContractDisputeResolvedEvent,
  type ContractDisputeAppealedEvent,
  type GenerationCreditsGrantedEvent,
  type GenerationCreditsRequestedEvent,
  type RemixSourceHoldChangedEvent,
  type RemixDraftSourceRemovedEvent,
  type X402RefundDueStaleEvent,
} from "../../events/event_types";
import { parseEnvList } from "../../config/env";
import { formatUsdCents, notifiableWalletForUserId } from "./notification_format";
import { SIGNUP_STARTER_REASON } from "../credits/generation-credits.service";

const prisma = createPrismaClient();

/** Plain-language cause of a remix source hold (#2601). Never blames the remixer. */
const REMIX_SOURCE_HOLD_CAUSES: Record<string, string> = {
  source_consent_revoked: "The original artist switched off remixing",
  source_withdrawn: "The original release was withdrawn from streaming",
  source_under_review: "The original track is under review",
  source_removed: "The original track was taken down",
};
const REMIX_SOURCE_HOLD_OUTLOOK: Record<string, string> = {
  source_consent_revoked: "It comes back by itself if they switch it on again. ",
  source_withdrawn: "It comes back by itself if the release is restored. ",
  source_under_review: "It comes back by itself if the review clears the track. ",
};

/** What an account is told when an admin decides on its catalog access (#2836). */
const CATALOG_ACCESS_DECISION_COPY: Record<"approved" | "declined" | "revoked", { title: string; message: string }> = {
  approved: { title: "Full catalog unlocked", message: "Your request was approved. You can now see the whole catalog." },
  declined: { title: "Catalog access request declined", message: "Your request for the full catalog was declined. You can ask again later." },
  revoked: { title: "Full catalog access ended", message: "You now see the open catalog. You can ask for full access again." },
};

/** Window in which a repeat credit request from the same user is coalesced. */
const CREDIT_REQUEST_DEDUPE_WINDOW_MS = 10 * 60 * 1000;
/** Window in which further waiting-list sign-ups add no new unread notice (#2662). */
const WAITLIST_NOTICE_COALESCE_MS = 10 * 60 * 1000;

interface NotificationPayload {
  walletAddress: string;
  type: string;
  title: string;
  message: string;
  disputeId?: string;
  releaseId?: string;
  stemListingId?: string;
  /** The crate a `crate_watch_match` notification leads to (#1967). */
  crateId?: string;
}

@Injectable()
export class NotificationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationService.name);
  private readonly subscriptions: Subscription[] = [];

  constructor(private readonly eventBus: EventBus) {}

  onModuleInit() {
    this.subscribeToDisputeEvents();
    this.subscribeToCreditRequests();
    this.subscribeToCreditGrants();
    this.subscribeToRefundDueAlerts();
    this.subscribeToRemixSourceHolds();
    this.subscribeToRemovedRemixDrafts();
    this.logger.log(
      "Notification service initialized — listening for dispute + credit-request + credit-grant + refund-due events",
    );
  }

  onModuleDestroy() {
    this.subscriptions.forEach((s) => s.unsubscribe());
    this.subscriptions.length = 0;
  }

  // ============ Event Bus Subscriptions ============

  private subscribeToDisputeEvents() {
    // DisputeFiled → notify content creator
    this.subscriptions.push(
      this.eventBus.subscribe("contract.dispute_filed", async (event: ContractDisputeFiledEvent) => {
        this.logger.log(`DisputeFiled: notifying creator for token ${event.tokenId}`);
        const creatorAddr = event.creatorAddress?.toLowerCase();
        if (!creatorAddr) return;

        await this.createNotification({
          walletAddress: creatorAddr,
          type: "dispute_filed",
          title: "Content Flagged",
          message: `Your content (Token #${event.tokenId}) has been flagged for review. A counter-stake of ${event.counterStake} wei was deposited.`,
          disputeId: event.disputeId,
        });
      }),
    );

    // DisputeResolved → notify both reporter and creator
    this.subscriptions.push(
      this.eventBus.subscribe("contract.dispute_resolved", async (event: ContractDisputeResolvedEvent) => {
        this.logger.log(`DisputeResolved: notifying parties for dispute ${event.disputeId}`);
        const outcomeMap: Record<string, string> = { "1": "upheld", "2": "rejected", "3": "inconclusive" };
        const outcome = outcomeMap[event.outcome] || "inconclusive";

        // Look up the dispute to find both parties
        const dispute = await prisma.dispute.findFirst({
          where: { disputeIdOnChain: event.disputeId },
        });

        if (dispute) {
          // Notify reporter
          await this.createNotification({
            walletAddress: dispute.reporterAddr,
            type: "dispute_resolved",
            title: `Dispute ${outcome === "upheld" ? "Upheld ✅" : outcome === "rejected" ? "Rejected ❌" : "Inconclusive ⚠️"}`,
            message: `Your report on Token #${dispute.tokenId} was ${outcome}. ${outcome === "upheld" ? "You can now claim your bounty." : outcome === "rejected" ? "Your counter-stake has been slashed." : "No action taken."}`,
            disputeId: event.disputeId,
          });

          // Notify creator
          await this.createNotification({
            walletAddress: dispute.creatorAddr,
            type: "dispute_resolved",
            title: `Dispute ${outcome === "upheld" ? "Upheld" : outcome === "rejected" ? "Rejected" : "Inconclusive"}`,
            message: `The dispute on your Token #${dispute.tokenId} was ${outcome}.`,
            disputeId: event.disputeId,
          });
        }
      }),
    );

    // DisputeAppealed → notify both parties
    this.subscriptions.push(
      this.eventBus.subscribe("contract.dispute_appealed", async (event: ContractDisputeAppealedEvent) => {
        this.logger.log(`DisputeAppealed: notifying parties for dispute ${event.disputeId}`);

        const dispute = await prisma.dispute.findFirst({
          where: { disputeIdOnChain: event.disputeId },
        });

        if (dispute) {
          const isReporterAppealing = event.appealerAddress?.toLowerCase() === dispute.reporterAddr;
          const otherParty = isReporterAppealing ? dispute.creatorAddr : dispute.reporterAddr;

          await this.createNotification({
            walletAddress: otherParty,
            type: "dispute_appealed",
            title: "Dispute Appealed",
            message: `The decision on Token #${dispute.tokenId} has been appealed (appeal #${event.appealNumber}). The dispute will be re-evaluated.`,
            disputeId: event.disputeId,
          });

          // Also notify the appealer as confirmation
          await this.createNotification({
            walletAddress: event.appealerAddress?.toLowerCase() || "",
            type: "dispute_appealed",
            title: "Appeal Submitted",
            message: `Your appeal on Token #${dispute.tokenId} (appeal #${event.appealNumber}) has been submitted. The dispute is now pending re-evaluation.`,
            disputeId: event.disputeId,
          });
        }
      }),
    );
  }

  private subscribeToCreditRequests() {
    // A user out of generation credits (#1334) → notify every configured
    // operator/admin so they can grant a top-up. Fans out to the same in-app
    // NotificationBell operators already use; the request itself is persisted
    // in the operator queue (#1885), which the web app opens for this type.
    this.subscriptions.push(
      this.eventBus.subscribe(
        "generation.credits_requested",
        async (event: GenerationCreditsRequestedEvent) => {
          const requesterId = event.userId?.toLowerCase();
          if (!requesterId) return;

          const operators = this.resolveOperatorWallets();
          if (operators.length === 0) {
            this.logger.warn(
              "Credit request received but no OPERATOR_ADDRESSES/ADMIN_ADDRESSES configured — nobody to notify",
            );
            return;
          }

          // Coalesce repeat requests (reloads, double-clicks) within the window
          // so a user cannot flood operators.
          const since = new Date(Date.now() - CREDIT_REQUEST_DEDUPE_WINDOW_MS);
          const recent = await prisma.notification.findFirst({
            where: {
              type: "credits_requested",
              message: { contains: requesterId },
              createdAt: { gte: since },
            },
          });
          if (recent) {
            this.logger.log(`Credit request from ${requesterId} coalesced (recent notification exists)`);
            return;
          }

          const note = event.note?.trim();
          const message =
            `A user is out of generation credits and asked for a top-up: ${requesterId}.` +
            (note ? ` Note: "${note}".` : "");

          for (const walletAddress of operators) {
            await this.createNotification({
              walletAddress,
              type: "credits_requested",
              title: "Credit request",
              message,
            });
          }
          this.logger.log(`Credit request from ${requesterId} → notified ${operators.length} operator(s)`);
        },
      ),
    );
  }

  private subscribeToCreditGrants() {
    // Credits landed on a user's meter (#1885) — from an operator granting a
    // queued request, or from a CLI/promo grant — → tell the recipient. The
    // automatic signup starter is not news to the user and is skipped. Only
    // ids that are wallet addresses have an inbox; others are skipped.
    this.subscriptions.push(
      this.eventBus.subscribe(
        "generation.credits_granted",
        async (event: GenerationCreditsGrantedEvent) => {
          if (event.reason === SIGNUP_STARTER_REASON) return;
          const walletAddress = notifiableWalletForUserId(event.userId);
          if (!walletAddress) {
            this.logger.log(
              `Credit grant for ${event.userId} not notified — user id is not a wallet address`,
            );
            return;
          }
          await this.createNotification({
            walletAddress,
            type: "credits_granted",
            title: "Generation credits added",
            message: `You received ${formatUsdCents(event.amountCents)} of generation credits.`,
          });
        },
      ),
    );
  }

  private subscribeToRemixSourceHolds() {
    // The platform held a published remix because of its source, or restored
    // it (#2601, ADR-LD-5 §4) -> tell the remixer what happened and that it is
    // not about them. Only ids that are wallet addresses have an inbox.
    this.subscriptions.push(
      this.eventBus.subscribe(
        "remix.source_hold_changed",
        async (event: RemixSourceHoldChangedEvent) => {
          const walletAddress = notifiableWalletForUserId(event.creatorId);
          if (!walletAddress) {
            this.logger.log(
              `Remix source hold on release ${event.releaseId} not notified - user id is not a wallet address`,
            );
            return;
          }
          const release = await prisma.release.findUnique({
            where: { id: event.releaseId },
            select: { title: true },
          });
          const name = release?.title ? `"${release.title}"` : "Your remix";
          if (!event.held) {
            await this.createNotification({
              walletAddress,
              type: "remix_source_hold_lifted",
              title: "Your remix is back",
              message: `${name} is available again.`,
              releaseId: event.releaseId,
            });
            return;
          }
          await this.createNotification({
            walletAddress,
            type: "remix_source_hold",
            title: "Your remix is on hold",
            message: `${REMIX_SOURCE_HOLD_CAUSES[event.reason] ?? REMIX_SOURCE_HOLD_CAUSES.source_withdrawn}, so ${name} is hidden for now. ${REMIX_SOURCE_HOLD_OUTLOOK[event.reason] ?? ""}People who already bought it keep it.`,
            releaseId: event.releaseId,
          });
        },
      ),
    );
  }

  private subscribeToRemovedRemixDrafts() {
    // An artist deleted a release, and an unpublished remix draft built on it
    // went with it (#2600, ADR-LD-5 §5) -> tell the draft's creator. Only ids
    // that are wallet addresses have an inbox; others are skipped.
    this.subscriptions.push(
      this.eventBus.subscribe(
        "remix.draft_source_removed",
        async (event: RemixDraftSourceRemovedEvent) => {
          const walletAddress = notifiableWalletForUserId(event.creatorId);
          if (!walletAddress) {
            this.logger.log(
              `Removed remix draft ${event.remixProjectId} not notified - user id is not a wallet address`,
            );
            return;
          }
          await this.createNotification({
            walletAddress,
            type: "remix_draft_removed",
            title: "A remix draft was removed",
            message: `The artist deleted "${event.sourceTrackTitle}", so your draft "${event.projectTitle}" was removed with it. Nothing you published or bought is affected.`,
          });
        },
      ),
    );
  }

  private subscribeToRefundDueAlerts() {
    // Stale `refund_due` x402 settlements (#1506) → notify every configured
    // operator/admin so a paid fan awaiting a manual refund is never left
    // waiting silently. The watchdog publishes one aggregate event per sweep, so
    // this fans it out once to the same in-app NotificationBell operators use.
    this.subscriptions.push(
      this.eventBus.subscribe(
        "x402.refund_due_stale",
        async (event: X402RefundDueStaleEvent) => {
          const operators = this.resolveOperatorWallets();
          if (operators.length === 0) {
            this.logger.warn(
              "Stale refund_due alert received but no OPERATOR_ADDRESSES/ADMIN_ADDRESSES configured — nobody to notify",
            );
            return;
          }

          const count = event.outstandingCount;
          const oldest = Math.round(event.oldestAgeHours);
          const message =
            `${count} paid collect${count === 1 ? "" : "s"} awaiting manual refund — ` +
            `oldest ${oldest}h. See the x402 refund runbook ` +
            `(docs/operations/x402_refund_due_runbook.md).`;

          for (const walletAddress of operators) {
            await this.createNotification({
              walletAddress,
              type: "x402_refund_due",
              title: "Refunds awaiting reconciliation",
              message,
            });
          }
          this.logger.log(
            `Stale refund_due alert (${count} outstanding) → notified ${operators.length} operator(s)`,
          );
        },
      ),
    );
  }

  /** Configured operator + admin wallets (lower-cased, de-duplicated). */
  /**
   * Tell operators someone joined the waiting list (#2662). Carries the role
   * only, never the address; the bell opens the invitations page. While an
   * operator has an unread one from the last few minutes, a burst of sign-ups
   * adds no more, so the form cannot flood the bell.
   */
  async notifyOperatorsOfWaitlistEntry(kind: "listener" | "artist") {
    const operators = this.resolveOperatorWallets();
    if (operators.length === 0) {
      this.logger.warn("Waiting-list entry received but no OPERATOR_ADDRESSES/ADMIN_ADDRESSES configured — nobody to notify");
      return 0;
    }
    const since = new Date(Date.now() - WAITLIST_NOTICE_COALESCE_MS);
    let notified = 0;
    for (const walletAddress of operators) {
      const recent = await prisma.notification.findFirst({
        where: { walletAddress, type: "waitlist_joined", read: false, createdAt: { gte: since } },
        select: { id: true },
      });
      if (recent) continue;
      const created = await this.createNotification({
        walletAddress,
        type: "waitlist_joined",
        title: "Waiting-list request",
        message: `Someone joined the waiting list as ${kind === "artist" ? "an artist" : "a listener"}.`,
      });
      if (created) notified += 1;
    }
    return notified;
  }

  /**
   * Tell admins someone asked for full catalog access (#2836). Carries no
   * account detail; the bell opens the Catalog access page. Coalesced like the
   * waiting-list notice so repeated requests cannot flood the bell.
   */
  async notifyAdminsOfCatalogAccessRequest() {
    const admins = parseEnvList(process.env.ADMIN_ADDRESSES, { lowercase: true });
    if (admins.length === 0) {
      this.logger.warn("Catalog access request received but no ADMIN_ADDRESSES configured — nobody to notify");
      return 0;
    }
    const since = new Date(Date.now() - WAITLIST_NOTICE_COALESCE_MS);
    let notified = 0;
    for (const walletAddress of admins) {
      const recent = await prisma.notification.findFirst({
        where: { walletAddress, type: "catalog_access_requested", read: false, createdAt: { gte: since } },
        select: { id: true },
      });
      if (recent) continue;
      const created = await this.createNotification({
        walletAddress,
        type: "catalog_access_requested",
        title: "Catalog access request",
        message: "Someone asked for access to the full catalog.",
      });
      if (created) notified += 1;
    }
    return notified;
  }

  /**
   * Tell an account an admin decided on its full catalog access (#2836).
   * Only ids that are wallet addresses have an inbox; others are skipped.
   */
  async notifyCatalogAccessDecision(userId: string, status: "approved" | "declined" | "revoked") {
    const walletAddress = notifiableWalletForUserId(userId);
    if (!walletAddress) {
      this.logger.log(`Catalog access decision for ${userId} not notified — user id is not a wallet address`);
      return null;
    }
    const copy = CATALOG_ACCESS_DECISION_COPY[status];
    return this.createNotification({ walletAddress, type: `catalog_access_${status}`, ...copy });
  }

  private resolveOperatorWallets(): string[] {
    const operators = parseEnvList(process.env.OPERATOR_ADDRESSES, { lowercase: true });
    const admins = parseEnvList(process.env.ADMIN_ADDRESSES, { lowercase: true });
    return Array.from(new Set([...operators, ...admins]));
  }

  // ============ Core Methods ============

  async createNotification(payload: NotificationPayload) {
    try {
      // Check notification preferences
      const prefs = await prisma.notificationPreference.findUnique({
        where: { walletAddress: payload.walletAddress },
      });

      // Default is all enabled; only skip if explicitly disabled
      if (prefs) {
        const prefMap: Record<string, boolean> = {
          dispute_filed: prefs.disputeFiled,
          dispute_resolved: prefs.disputeResolved,
          dispute_appealed: prefs.disputeAppealed,
          evidence_submitted: prefs.evidenceSubmitted,
          listing_expiring_soon: prefs.listingExpiringSoon,
          listing_expired: prefs.listingExpired,
        };
        if (prefMap[payload.type] === false) {
          this.logger.log(`Skipping notification (disabled by preference): ${payload.type} for ${payload.walletAddress}`);
          return null;
        }
      }

      const notification = await prisma.notification.create({
        data: {
          walletAddress: payload.walletAddress,
          type: payload.type,
          title: payload.title,
          message: payload.message,
          disputeId: payload.disputeId,
          releaseId: payload.releaseId,
          stemListingId: payload.stemListingId,
          crateId: payload.crateId,
        },
      });

      // Emit internal event for WebSocket gateway to pick up
      this.eventBus.publish({
        eventName: "notification.created" as const,
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        walletAddress: payload.walletAddress,
        notificationId: notification.id,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        disputeId: payload.disputeId,
        releaseId: payload.releaseId,
        stemListingId: payload.stemListingId,
        crateId: payload.crateId,
      });

      this.logger.log(`Created notification ${notification.id} (${payload.type}) for ${payload.walletAddress}`);
      return notification;
    } catch (error) {
      this.logger.error(`Failed to create notification: ${error}`);
      return null;
    }
  }

  async createListingLifecycleNotification(payload: NotificationPayload & { stemListingId: string }) {
    const existing = await prisma.notification.findFirst({
      where: {
        walletAddress: payload.walletAddress,
        type: payload.type,
        stemListingId: payload.stemListingId,
      },
    });
    if (existing) return existing;

    return this.createNotification(payload);
  }

  async getNotifications(walletAddress: string, limit = 20, offset = 0) {
    return prisma.notification.findMany({
      where: { walletAddress },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    });
  }

  async getUnreadCount(walletAddress: string) {
    return prisma.notification.count({
      where: { walletAddress, read: false },
    });
  }

  /** The wallet address a notification belongs to, or null when it does not exist. */
  async getNotificationWalletAddress(notificationId: string): Promise<string | null> {
    const notification = await prisma.notification.findUnique({
      where: { id: notificationId },
      select: { walletAddress: true },
    });
    return notification?.walletAddress ?? null;
  }

  async markAsRead(notificationId: string) {
    return prisma.notification.update({
      where: { id: notificationId },
      data: { read: true },
    });
  }

  async markAllAsRead(walletAddress: string) {
    return prisma.notification.updateMany({
      where: { walletAddress, read: false },
      data: { read: true },
    });
  }

  async getPreferences(walletAddress: string) {
    return prisma.notificationPreference.upsert({
      where: { walletAddress },
      create: { walletAddress },
      update: {},
    });
  }

  async updatePreferences(
    walletAddress: string,
    prefs: {
      disputeFiled?: boolean;
      disputeResolved?: boolean;
      disputeAppealed?: boolean;
      evidenceSubmitted?: boolean;
      listingExpiringSoon?: boolean;
      listingExpired?: boolean;
    },
  ) {
    return prisma.notificationPreference.upsert({
      where: { walletAddress },
      create: { walletAddress, ...prefs },
      update: prefs,
    });
  }
}

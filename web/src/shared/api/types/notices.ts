// ============ Platform notices (#2146) ============

export type PlatformNoticeCategory = "policy" | "terms" | "incident" | "moderation" | "account" | "refund" | "purchase" | "service";

export type PlatformNoticeAudienceRole = "listener" | "artist" | "operator" | "admin";

export type PlatformNoticeAudience = "all" | `role:${PlatformNoticeAudienceRole}`;

export type PlatformNotice = {
  id: string;
  kind: "broadcast" | "targeted";
  category: PlatformNoticeCategory;
  title: string;
  body: string;
  link: string | null;
  effectiveAt: string | null;
  createdAt: string;
  readAt: string | null;
};

export type PlatformNoticeList = { notices: PlatformNotice[]; unreadCount: number };

export type SentBroadcastNotice = {
  id: string;
  category: PlatformNoticeCategory;
  title: string;
  body: string;
  link: string | null;
  audience: PlatformNoticeAudience;
  effectiveAt: string | null;
  expiresAt: string | null;
  active: boolean;
  createdBy: string;
  createdAt: string;
  readCount: number;
};

export type BroadcastNoticeInput = {
  audience: PlatformNoticeAudience;
  category: PlatformNoticeCategory;
  title: string;
  body: string;
  effectiveAt?: string;
  expiresAt?: string;
};

/** The active service status (#2667), public: shown on the sign-in screen. */
export interface ServiceStatus {
  id: string;
  title: string;
  body: string;
  link: string | null;
  createdAt: string;
}

// ============ Support requests (#2667) ============

export type SupportTopic = "account" | "uploads" | "payments" | "listening" | "rights" | "other";

export type SupportRequestStatus = "new" | "answered" | "closed";

export interface SupportRequestInput {
  topic: SupportTopic;
  message: string;
  email?: string;
  /** Honeypot: always empty from the real form. */
  website?: string;
}

export interface SupportRequestReceipt {
  id: string;
  status: SupportRequestStatus;
  createdAt: string;
  receiptSent: boolean;
}

export interface AdminSupportRequest {
  id: string;
  topic: SupportTopic;
  message: string;
  status: SupportRequestStatus;
  signedIn: boolean;
  userId: string | null;
  replyTo: string | null;
  createdAt: string;
  statusChangedAt: string | null;
  kind: SupportKind;
  feeling: FeedbackFeeling | null;
  /** The page's route, such as `/release/[id]`: never which release. */
  page: string | null;
  appVersion: string | null;
  moment: FeedbackMoment | null;
  hasScreenshot: boolean;
}

/** "Tell us" feedback (#3034) shares the support queue as its own kind. */
export type SupportKind = "request" | "feedback";
export type FeedbackFeeling = "love" | "confusing" | "broken";
export type FeedbackMoment = "dj_session" | "release_live";

export interface FeedbackInput {
  feeling: FeedbackFeeling;
  message: string;
  page: string;
  appVersion: string;
  moment?: FeedbackMoment;
  screenshot: File | null;
}

export interface AdminSupportList {
  requests: AdminSupportRequest[];
  counts: Record<SupportRequestStatus, number>;
  /** Feedback only: how many each page received. */
  pages: Array<{ page: string; count: number }>;
}

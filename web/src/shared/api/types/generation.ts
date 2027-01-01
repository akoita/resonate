// ========== Generation API ==========

export type LyriaSongPlanSection = {
  id: string;
  label: string;
  startSeconds: number | null;
  endSeconds: number | null;
  timestampLabel: string | null;
  summary: string;
};

export type LyriaSongPlan = {
  rawText: string;
  sections: LyriaSongPlanSection[];
  lyrics: string[];
};

export type SupportedGenerationDuration = 30 | 60 | 120 | 180 | 240 | 300;

export type GenerationQuoteResponse = {
  provider: "lyria-002" | "lyria-3-pro-preview" | "lyria-4";
  durationSeconds: SupportedGenerationDuration;
  costCents: number;
  replayCostCents: 0;
  isEditTurn: boolean;
  targetSection: string | null;
  remainingBalanceCents: number;
  sufficientBalance: boolean;
  aiDisclosureLevel: "ALL";
};

export type GenerationVersionRecord = {
  releaseId: string;
  trackId: string;
  artistId: string;
  versionNumber: number;
  parentTrackId: string | null;
  rootTrackId: string;
  provider: string;
  title: string;
  prompt: string;
  negativePrompt: string | null;
  editInstruction: string | null;
  targetSection: string | null;
  songPlan: LyriaSongPlan | null;
  durationSeconds: number;
  costCents: number;
  generatedAt: string;
  audioUri: string;
  aiDisclosureLevel: "ALL";
};

export type GenerationStatusResponse = {
  jobId: string;
  status: "queued" | "generating" | "storing" | "finalizing" | "complete" | "completed" | "failed";
  trackId?: string;
  releaseId?: string;
  error?: string;
  provider?: "lyria-002" | "lyria-3-pro-preview" | "lyria-4";
  songPlan?: LyriaSongPlan;
  parentTrackId?: string | null;
  rootTrackId?: string | null;
  versionNumber?: number;
  editInstruction?: string | null;
  targetSection?: string | null;
  durationSeconds?: number;
  costCents?: number;
};

export type GenerationCreditTransaction = {
  id: string;
  type: string;
  amountCents: number;
  /** Part of `amountCents` that moved through the Artist Pro allowance (#2408). */
  allowanceCents?: number;
  reason: string;
  jobId: string | null;
  balanceAfterCents: number;
  createdAt: string;
};

/**
 * The Artist Pro monthly generation allowance (#2408): credited on each paid
 * invoice, spent before bought credits, expiring at the end of the month.
 */
export type GenerationAllowance = {
  remainingCents: number;
  grantedCents: number;
  spentCents: number;
  periodStart: string | null;
  /** When the live allowance ends (it resets with the next paid month); null when none is live. */
  expiresAt: string | null;
  /** Unused allowance that lapsed when the previous month ended. */
  previousExpiredCents: number;
  previousEndedAt: string | null;
};

export type GenerationCreditBalance = {
  /** Bought and promo credits. The Artist Pro allowance is reported apart. */
  balanceCents: number;
  /** What a generation can spend now: the live allowance plus the balance (#2408). */
  spendableCents?: number;
  allowance?: GenerationAllowance | null;
  priceCentsPer30s: number;
  recentTransactions: GenerationCreditTransaction[];
};

/**
 * A user's request for more generation credits, as seen by the operator
 * review queue (#1885). `balanceCents` is the requester's current balance.
 */
export type CreditRequest = {
  id: string;
  userId: string;
  note: string | null;
  status: "pending" | "granted" | "dismissed";
  requestedAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  grantedCents: number | null;
  resolutionNote: string | null;
  balanceCents: number;
};

export type CreditRequestStatusFilter = "pending" | "resolved" | "all";

/**
 * A single metered-action rate quota, sourced from the backend metered-action
 * registry (#1422). Independent of the monetary credit balance — hitting a
 * limit means "wait for reset", not "top up".
 */
export type UsageLimit = {
  kind: "lyria" | "remix_draft";
  label: string;
  remaining: number;
  limit: number;
  /** 0-100: how much of the window's quota is still available. */
  percentLeft: number;
  windowSeconds: number;
  /** ISO timestamp of when the window resets, or null when idle (no requests). */
  resetsAt: string | null;
};

/**
 * Credit spend attributed to one metered action kind over the breakdown
 * period (#1422). `unitCostCents` is the registry unit size at the live price.
 */
export type UsageBreakdownItem = {
  kind: "lyria" | "remix_draft";
  /** Sub-line within the kind (#1933), e.g. "part_take"; equals `kind` if unsplit. */
  lineId: string;
  label: string;
  unitSeconds: number;
  unitCostCents: number;
  charges: number;
  spentCents: number;
  refundedCents: number;
  netCents: number;
};

export type UsageBreakdown = {
  periodDays: number;
  /** ISO timestamp the period starts at. */
  since: string;
  items: UsageBreakdownItem[];
};

/**
 * Unified Usage & Billing snapshot for the current user (#1422): the monetary
 * credit balance + ledger, per-kind usage limits (% left, reset time), the
 * per-kind spend breakdown, and the current plan tier. Read from
 * `GET /usage/summary`. Credits, limits and breakdown are separate concepts.
 */
export type UsageSummary = {
  credits: GenerationCreditBalance;
  limits: UsageLimit[];
  breakdown: UsageBreakdown;
  plan: UsagePlan;
};

/**
 * The person's plan (#2406), from the one entitlement service: `pro` from an
 * Artist Pro subscription (#2407) or an operator or promo grant. Pro tools are
 * still free for everyone. `monthlyAllowanceCents` is the generation allowance
 * a paid subscription credits each month (#2408), null otherwise.
 */
export type UsagePlan = {
  tier: "free" | "pro";
  monthlyAllowanceCents: number | null;
  source?: "stripe_subscription" | "operator_grant" | "promo";
  validUntil?: string;
};

export type GenerationListItem = {
  releaseId: string;
  trackId: string;
  artistId: string;
  title: string;
  prompt: string;
  negativePrompt: string | null;
  seed: number | null;
  provider: string;
  generatedAt: string;
  durationSeconds: number;
  cost: number;
  audioUri: string | null;
};

export type GenerationAnalytics = {
  totalGenerations: number;
  totalCost: number;
  rateLimit: {
    remaining: number;
    limit: number;
    resetsAt: string | null;
  };
};

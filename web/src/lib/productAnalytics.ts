import {
  isClientTelemetryRefused,
  recordProductAnalyticsEvent,
  type ProductAnalyticsInput,
} from "./api";
import { isProductAnalyticsAllowed, noteServerRefusal } from "./analyticsConsent";
import { TOKEN_KEY } from "./authSession";

const SESSION_STORAGE_KEY = "resonate.product.sessionId";

export const PRODUCT_ANALYTICS_EVENT_NAMES = [
  "player.segment_loop_enabled",
  "player.segment_loop_updated",
  "player.segment_loop_disabled",
  "player.repeat_count_set",
  "player.repeat_count_updated",
  "player.repeat_count_cleared",
  "onboarding.started",
  "onboarding.step_viewed",
  "onboarding.step_completed",
  "onboarding.completed",
  "onboarding.abandoned",
  "playlist.created",
  "playlist.updated",
  "playlist.track_added",
  "playlist.track_removed",
  "playlist.played",
  "playlist.visibility_changed",
  "playlist.shared",
  "playlist.saved",
  "playlist.removed_from_library",
  "library.saved",
  "library.removed",
  "player.track_shared",
  "search.submitted",
  "search.result_clicked",
  "marketplace.listing_viewed",
  "marketplace.checkout_started",
  "marketplace.purchase_intent",
  "marketplace.owner_inventory_viewed",
  "marketplace.license_shared",
  "marketplace.stem_previewed",
  "player.action_impression",
  "player.action_selected",
  "artist.upload_started",
  "artist.upload_step_completed",
  "artist.catalog_viewed",
  "artist.action_card_impression",
  "artist.action_card_clicked",
  "wallet.connected",
  "wallet.faucet_requested",
  "wallet.budget_set",
  "agent.intent_viewed",
  "agent.intent_selected",
  "agent.session_started",
  "agent.session_stopped",
  "agent.next_pick_requested",
  "agent.up_next_action",
  "agent.ask_dj",
  // #2799: an artist intro in a DJ session finished, was skipped or failed; or the listener turned intros off/on.
  "agent.artist_intro",
  "agent.first_track_played",
  "settings.updated",
  "taste_memory.settings_updated",
  "taste_memory.signal_hidden",
  "taste_memory.signal_restored",
  "taste_memory.reset",
  "community.profile_updated",
  "community.profile_visibility_updated",
  "community.profile_showcase_updated",
  "community.artist_tab_viewed",
  "community.room_selected",
  "community.room_join_clicked",
  "remix.cta_impression",
  "remix.cta_clicked",
  "remix.studio_opened",
  "remix.studio_saved",
  "remix.studio_action_unavailable",
  "remix.published",
  "remix.published_shared",
  "punchline.drop_viewed",
  "punchline.preview_played",
  "punchline.collect_started",
  "punchline.collect_completed",
  "punchline.moment_shared",
  "shows.campaign_shared",
  "recommendation.served",
  "recommendation.clicked",
] as const;

export type ProductAnalyticsEventName = (typeof PRODUCT_ANALYTICS_EVENT_NAMES)[number];

export type ProductAnalyticsPayloadValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | string[]
  | number[]
  | boolean[];

export type ProductAnalyticsPayload = Record<string, ProductAnalyticsPayloadValue>;

export type ProductAnalyticsEventInput = Omit<
  ProductAnalyticsInput,
  "eventName" | "sessionId" | "clientEventId" | "payload"
> & {
  sessionId?: string;
  clientEventId?: string;
  payload?: ProductAnalyticsPayload;
};

export function getProductAnalyticsSessionId() {
  if (typeof window === "undefined") {
    return "product_ssr";
  }

  const generated = createProductAnalyticsId("product_session");

  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing) {
      return existing;
    }
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, generated);
  } catch {
    return generated;
  }

  return generated;
}

export function createProductAnalyticsClientEventId() {
  return createProductAnalyticsId("product_event");
}

export async function recordProductAnalytics(
  token: string | null | undefined,
  eventName: ProductAnalyticsEventName,
  input: ProductAnalyticsEventInput = {},
) {
  if (!token) return null;

  // #1772: no consent, no event. This also drops events fired before the
  // decision has loaded — deliberately, since "not known yet" is not a grant,
  // and queuing them for replay after a grant would collect them beforehand
  // anyway. The server refuses these too; this stops the browser sending them.
  if (!isProductAnalyticsAllowed()) return null;

  const { subjectType, subjectId, ...eventInput } = input;
  const event: ProductAnalyticsInput = {
    ...eventInput,
    ...(subjectType && subjectId ? { subjectType, subjectId } : {}),
    eventName,
    sessionId: input.sessionId ?? getProductAnalyticsSessionId(),
    clientEventId: input.clientEventId ?? createProductAnalyticsClientEventId(),
    source: input.source ?? "web",
    payload: input.payload ? compactProductAnalyticsPayload(input.payload) : undefined,
  };

  try {
    const response = await recordProductAnalyticsEvent(token, event);
    if (isClientTelemetryRefused(response)) {
      // The server says this person has not consented. Stop, do not retry.
      noteServerRefusal();
      return null;
    }
    return response;
  } catch (error) {
    if (process.env.NODE_ENV !== "test") {
      console.warn("[Analytics] Product event dropped", { eventName, error });
    }
    return null;
  }
}

export function recordProductAnalyticsFromBrowser(
  eventName: ProductAnalyticsEventName,
  input: ProductAnalyticsEventInput = {},
) {
  const token = getStoredAnalyticsToken();
  void recordProductAnalytics(token, eventName, input);
}

export function compactProductAnalyticsPayload(payload: ProductAnalyticsPayload) {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

function getStoredAnalyticsToken() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function createProductAnalyticsId(prefix: string) {
  if (typeof window !== "undefined" && "crypto" in window && "randomUUID" in window.crypto) {
    return window.crypto.randomUUID();
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

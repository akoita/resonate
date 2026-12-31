import type { LicenseRequestKind, LicenseRequestStatus } from "./api";

/**
 * "Ask the artist" (#3133). Keys are in the `LicenseRequests` messages; the
 * server's reason code picks the sentence, never the server's own text.
 */
export type LicenseRequestErrorKey =
  | "error.ownTrack"
  | "error.artistUnreachable"
  | "error.alreadyAsked"
  | "error.dailyLimit"
  | "error.aiNotPaid"
  | "error.send";

const ERROR_KEYS: Record<string, LicenseRequestErrorKey> = {
  own_track: "error.ownTrack",
  artist_unreachable: "error.artistUnreachable",
  already_asked: "error.alreadyAsked",
  daily_limit: "error.dailyLimit",
  fully_ai_not_paid: "error.aiNotPaid",
};

export function licenseRequestErrorKey(code: string | null | undefined): LicenseRequestErrorKey {
  return code && Object.hasOwn(ERROR_KEYS, code) ? ERROR_KEYS[code] : "error.send";
}

export type LicenseRequestKindKey = "kind.business" | "kind.release";

export function licenseRequestKindKey(kind: LicenseRequestKind): LicenseRequestKindKey {
  return kind === "release_outside" ? "kind.release" : "kind.business";
}

export type LicenseRequestStatusKey = "status.pending" | "status.open" | "status.declined";

export function licenseRequestStatusKey(status: LicenseRequestStatus): LicenseRequestStatusKey {
  if (status === "open") return "status.open";
  if (status === "declined") return "status.declined";
  return "status.pending";
}

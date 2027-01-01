// ---------------------------------------------------------------------------
// Invitation-only registration and the waiting list (#2662)
// ---------------------------------------------------------------------------

export type RegistrationStatus = {
  mode: "open" | "invite";
  artistCapReached: boolean;
  waitlist: boolean;
};

export type InvitationRole = "listener" | "artist";

export type InvitationCheck =
  | { status: "valid"; role: InvitationRole }
  | { status: "invalid" | "expired" | "used" | "artist_cap_reached" };

export type InvitationSummary = {
  id: string;
  codeHint: string;
  role: InvitationRole;
  maxUses: number;
  useCount: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdByUserId: string;
  issuedBy: "operator" | "artist";
  waitlistEntryId: string | null;
  createdAt: string;
  state: "active" | "used" | "expired" | "revoked";
};

/** A new invitation: the only time the code itself is returned. */
export type CreatedInvitation = InvitationSummary & { code: string };

export type WaitlistEntry = {
  id: string;
  email: string;
  kind: InvitationRole;
  consentVersion: string;
  consentedAt: string;
  createdAt: string;
  invitedAt: string | null;
  invitationId: string | null;
  joined: boolean;
};

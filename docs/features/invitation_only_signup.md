# Invitation-Only Sign-Up

**Status:** implemented (#2662)
**Audience:** listeners, artists, operators

## What it does

Registration can run in one of two modes, set by `REGISTRATION_MODE`:

- `open` (the default): any new passkey creates an account, as before.
- `invite`: a new account needs a valid invitation code. Signing in to an
  existing account works the same in both modes.

The mode is decided by the server at sign-in. The web app asks the server
which mode it is in and, in invitation mode, opens a sign-up dialog that
checks a code before the passkey prompt.

## Invitations

- A code is twelve characters (`XXXX-XXXX-XXXX`), shown once when it is made.
  Only a hash is stored, with the last four characters as a hint.
- Each code has a role (`listener` or `artist`), a number of uses and an
  optional expiry. Operators create, list and revoke codes at
  `/admin/invitations`; every action is in the admin audit log, without the
  code.
- A link with `?invite=<code>` opens the sign-up dialog with the code filled
  in.
- Code checks and redemptions are rate limited, so codes cannot be guessed.
  A revoked and an unknown code get the same answer.

## Founding artists and the cap

- Redeeming an `artist` code makes the account a founding artist. In
  invitation mode only founding artists (and operators) can set up an artist
  profile; an existing listener account enters an artist code on
  `/artist/onboarding`.
- `FOUNDING_ARTIST_CAP` caps the founding-artist places. Places are counted
  when a code is used, under a lock, so two people cannot both take the last
  one. When the cap is reached, artist codes are refused with a plain message
  and the waiting list is offered.
- Each founding artist can create `FOUNDING_ARTIST_LISTENER_INVITES` listener
  codes (default 3) from Settings → Artist. Each works once and expires after
  30 days.

## Waiting list

- A person without a code leaves an email address and whether they are a
  listener or an artist, and agrees to be written to about their invitation.
  The consent wording version and date are stored.
- The form answers the same whether or not the address was already listed.
- The public marketing website's "Request an invite" buttons open the same
  form in a dialog (email, listener or artist, consent) and post to
  `POST /waitlist` from the website's origin, which must be in the backend's
  `CORS_ORIGIN` list ([#2972](https://github.com/akoita/resonate/issues/2972)).
- The dialog replaces the form with a clear confirmation and moves focus to
  it. When platform email is configured, a fixed-wording confirmation email
  goes to the address (at most one per address per day; a send failure never
  fails the sign-up), and the dialog says so.
- Each new entry adds a "Waiting-list request" notice to every operator's and
  admin's notifications bell, leading to `/admin/invitations`. It names the
  role only, never the address, and a burst of sign-ups adds at most one
  unread notice per operator every ten minutes.
- Operators see the list at `/admin/invitations` (it reloads when a new
  entry's notice arrives, when the tab is shown again, or from Refresh),
  export it as CSV, make a single-use code for an entry, or remove an entry
  on request. When platform email is configured, Invite emails the code to
  the entry's address with a link that opens sign-up with the code filled
  in; otherwise (or if sending fails) the operator sends the code shown.
  Removing an entry also stops its unused code, so the address can join
  again and get a fresh invitation.
- The sign-up window starts fresh each time it opens: an earlier "You're on
  the waiting list" confirmation does not stay on screen after the entry is
  removed, and "Use another address" goes back to the form. A six-digit
  number typed as an invitation code is answered with a hint that it is an
  email sign-in code, not an invitation.
- When the code made for an entry is used, the entry is linked to the new
  account, so it is included in that account's data export and deleted by
  account erasure.
- One email, one account (#2881). When an entry's address is already a
  confirmed contact address on an account, Invite makes no listener code and
  emails a reminder to sign in instead. An artist entry still gets a code,
  with wording that asks the person to sign in and enter it in artist
  onboarding. A code made for such an entry does not open a new account.

## Sign-in answers

`POST /auth/verify` answers a refused registration with one of
`invite_required`, `invite_invalid`, `invite_expired`, `invite_used`,
`invite_artist_cap_reached` or `invite_existing_account` (the code was emailed
to an address that already has an account, #2881). A use of a code is counted before the account is
created and given back if creating it fails.

## Routes

| Route | Who |
| --- | --- |
| `GET /auth/registration` | anyone: mode, whether the artist cap is reached |
| `POST /auth/invitations/check` | anyone, rate limited: a read-only code check |
| `POST /waitlist` | anyone, rate limited |
| `POST /invitations/redeem` | signed in: use an artist code on an existing account |
| `GET`/`POST /invitations/mine` | signed in: a founding artist's own listener codes |
| `GET`/`POST /admin/invitations`, `POST /admin/invitations/:id/revoke` | admin, operator |
| `GET /admin/waitlist`, `POST /admin/waitlist/:id/invite`, `DELETE /admin/waitlist/:id` | admin, operator |

## Privacy

`Invitation`, `InvitationRedemption` and `WaitlistEntry` are in the personal
data export (the code hash is redacted). Erasure deletes waiting-list entries
and keeps invitations and redemptions, which hold no free text and follow the
rotated account id.

## Business model

Vision-neutral infrastructure. No fee, split, price or payout change.

## Tests

- `backend/src/tests/invitations.integration.spec.ts`: single use, expiry,
  revocation, simultaneous use, giving a use back, the cap, the artist
  profile rule, the founding-artist allowance, the waiting list.
- `backend/src/tests/auth.controller.spec.ts`: the sign-in door in
  invitation mode.
- `backend/src/tests/invitations.controller.http.spec.ts`: route access,
  validation and the audit record.

### Checked before anything is created (#2881)

The sign-up dialog's code check gives the same answer account creation would
for a code emailed to an address that already has an account: it says to sign
in instead, before a passkey is made on the device.

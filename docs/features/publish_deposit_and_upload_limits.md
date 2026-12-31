---
title: "Publishing Without a Deposit, With Upload Limits"
status: implemented
owner: "@akoita"
issue: 2659
depends_on: [stake-visibility-views, artist-upload-flow-mvp]
---

# Publishing Without a Deposit, With Upload Limits

## Goal

Let a deployment run publishing with no Content Protection deposit, and keep
the job the deposit did (slowing abuse by new accounts) with plain upload
limits instead. ADR-BM-6: vision-neutral infrastructure; it moves no money and
changes no fee or split.

## Who it is for

- **Artists** publish without a deposit and without waiting for the on-chain
  record; accounts that are not yet verified see what they may still upload once a limit is close (a fifth
  or less left after this upload) or reached.
- **Admins** lift the limits for one account (a known artist with a large
  catalog) or restore them, from the user's record in the admin area.

## How it works

### Deposit mode

`PUBLISH_DEPOSIT_MODE=none` (backend) makes every trust tier's stake
requirement read zero (`GET /api/trust/:artistId` returns `stakeAmountWei: "0"`
and `depositWaived: true`). The upload page then attests the release on-chain
without a stake, in the background (see [The record never holds a release
back](#the-record-never-holds-a-release-back)). Any other value, or none, keeps
the deposit (`required`), which is placed with the record before any file is
sent.

- The tier's nominal deposit still sets the listing price cap the app applies
  when minting and listing (`maxListingPriceWei`). The marketplace contract
  caps prices only for releases with an active stake, so without a deposit the
  cap is applied by the app, not the chain.
- Stakes already deposited are untouched and stay claimable from My Stakes.
- The upload page then shows no deposit step and no step before the files:
  progress starts at "Send your files". Where selling is on, the Content Protection card under
  **Selling** says "No deposit" and explains the price cap.
- On a release page, the Content Protection card shows "Deposit: None needed"
  for an unstaked release (the status endpoint returns `depositWaived`), with
  no stake, escrow or "Not staked" status. The stake-backed "Report stolen
  content" dispute link is hidden, leaving "Report this release" (the
  no-account notice form) as the one way to report.

### The record never holds a release back

With no deposit due, Publish sends the files at once. The on-chain record that
the upload is this account's (the Content Protection attestation) is written
while the files are on their way, and nothing it does can stop or fail the
release:

- A passkey account may see its device prompt, as before. Cancelling it, or a
  prompt that fails, leaves the release published and unrecorded.
- An email or Google account signs with its provider session. When that session
  has ended, the record is skipped: nobody is asked to prove their address
  again for it (`openAccount({ quiet: true })`).
- An account with no fee money still asks for its free test money, and is not
  stopped when none arrives.

Three rules keep the background record out of the way:

- Once the files are in, the page waits at most 8 seconds for a record that is
  nearly written, then says the page can be left.
- When the files cannot be sent, a record that has not yet asked for anything
  stops: no prompt and no record for a release that was not published.
- One record runs at a time: publishing again never starts a second beside it.

A release published without its record shows "Not Self-Attested" in its Content
Protection card. The record is still needed to mint and list stems, and the
release page asks for it at that moment ("protect before mint"), so selling is
unchanged. Stake-backed reports need the record too; the no-account notice form
does not.

When a deposit is due, nothing changes: the record and the deposit come first,
and a failure there stops the release with help in place.

Tests: `web/tests/upload.authenticated.spec.ts`.

### Upload limits

Accounts that are not verified (any trust tier but `verified`) and whose limits
an admin has not lifted may upload, per artist profile:

| Limit | Variable | Default |
| --- | --- | --- |
| Releases in the last 24 hours | `UPLOAD_LIMIT_RELEASES_PER_DAY` | 5 |
| Tracks in the last 24 hours | `UPLOAD_LIMIT_TRACKS_PER_DAY` | 50 |
| Releases in total | `UPLOAD_LIMIT_RELEASES_TOTAL` | 50 |
| Tracks in total | `UPLOAD_LIMIT_TRACKS_TOTAL` | 500 |

`unlimited`, `off` or `0` turns one limit off; an unreadable value keeps the
default. The limits apply whatever the deposit mode.

- `IngestionService.handleFileUpload` checks the limits for the whole upload
  before any file is stored and refuses with `403 { code:
  "upload_limit_reached", limit, max, used }` and a plain message.
- `GET /api/trust/me/upload-limits` returns the caller's limits, what was used
  and what is left; the upload page shows it and holds Publish when the upload
  would go over a limit.
- `POST /api/trust/:artistId/upload-limits { lifted }` (admin) lifts or
  restores the limits. `CreatorTrust.uploadLimitsLiftedAt` / `uploadLimitsLiftedBy`
  record it, and the admin audit log records `trust.upload_limits_changed`.
  The admin user record shows an Upload limits section for people with an
  artist profile.

## Tests

- `backend/src/tests/upload_limits.integration.spec.ts`: limit boundaries
  (one past each limit is refused, the 24-hour window, a limit turned off),
  lifting and restoring, verified artists, and the stake requirement with the
  deposit waived.
- `web/src/components/upload/UploadLimitsNotice.test.tsx`,
  `web/src/app/admin/users/[id]/UploadLimitsPanel.test.tsx`.

## References

- [Stake Visibility Views](stake_visibility_views.md)
- [Artist Upload Flow MVP](artist_upload_flow_mvp.md)
- [Rights Verification Workflow](rights_verification_workflow.md)

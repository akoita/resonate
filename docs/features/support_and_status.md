# Contact support, feedback and service status

Status: `done` — [#2667](https://github.com/akoita/resonate/issues/2667)
(Vision Sprint 59 "Clear for newcomers").

Feedback ("Tell us") added by [#3034](https://github.com/akoita/resonate/issues/3034).

Revenue line: vision-neutral operations. No fee, split, price or payout change.

## What it is

- **Contact support** (`/support`): a short public form (topic, message, an
  optional reply address). Signed in, the request is linked to the account and
  answered at the person's confirmed contact address unless they give another.
  Signed out, the reply address is optional: without one, nobody can answer.
- **Operator queue** (`/admin/support`): requests newest first, filtered by
  status `new`, `answered` or `closed`, with the reply address and a link to
  the account. Operators answer from their own mailbox and mark the request.
- **Tell us** (#3034): a button in the top bar of every page for signed-in
  people, phones included. Open it, tap a feeling (love it, confusing, broken),
  and it is sent: two taps. Words and a picture are optional and come first.
- **One gentle question** after an AI DJ session is stopped, or when an artist
  opens their own release that went live in the last 14 days. Each moment is
  asked once per browser, at most one a week, never while the usage question is
  open. **Don't ask again** and Settings → Help & tips turn it off. Kept in
  `localStorage` (`resonate.feedbackPrompt`).
- **Service status**: an `incident` broadcast to everyone. The notices composer
  (`/admin/notices`) offers three templates (slow or partly down, outage,
  resolved; resolved ends by itself after 24 hours), and every active sent
  broadcast has **End now**. The newest active incident broadcast to everyone
  is also shown, without a session, on the sign-in screen (`AuthGate`).
- Entry points: the footer (`LegalFooter`), Settings → Troubleshooting, the
  User Guide article `contact-support`, and the status line itself.

## What feedback says about the person

- Sent: the account, the feeling, the page as a route (`/release/[id]`), the
  app version, and whatever words or picture the person adds. The panel shows
  the page and version before anything is sent.
- Not sent: which release, artist, person or search was open, or what was
  playing. `feedbackPage()` builds the route in the browser and the backend
  refuses anything that isn't one.
- A picture is redrawn in the browser before upload, which drops what the
  device wrote in the file, such as a location.
- Export lists the feedback without the storage location. Erasure deletes the
  rows, then the stored pictures after the commit.

## Backend

| Route | Access | Notes |
| --- | --- | --- |
| `POST /support/requests` | public (`OptionalJwtAuthGuard`) | Class DTO; 10 per hour per IP; 5 per day per account, or per reply address when signed out (`429 support_rate_limited`); honeypot `website`. Sends a receipt with the reference (never the message) when an address is known and email is configured. |
| `POST /support/feedback` | signed in, `@RequireSurface("feedback")` | Multipart: `feeling`, `page`, `message?`, `appVersion?`, `moment?`, `screenshot?` (PNG, JPEG or WebP, checked by content). 20 per hour and 30 per day per account, counted apart from support messages. |
| `GET /admin/support/requests?kind=&status=&page=` | admin, operator | `@AdminAudit("support.requests_viewed")`; `kind` is `request` (default) or `feedback`. Returns status counts, and for feedback the number per page. |
| `GET /admin/support/requests/:id/screenshot` | admin, operator | `@AdminAudit("support.screenshot_viewed")`; `private, no-store`. |
| `PATCH /admin/support/requests/:id` | admin, operator | `{ status }`; `@AdminAudit("support.request_status_changed")` with the id and status only. |
| `GET /notices/status` | public | `{ status: null \| { id, title, body, link, createdAt } }`: only what every signed-in person already sees in the banner. |
| `POST /notices/:id/end` | admin, operator | Sets `expiresAt` to now on a broadcast; `@AdminAudit("notice.broadcast_ended")`. |

Model `SupportRequest` (migration `20261126120000_support_requests`): `userId?`
(cascade), `email?`, `topic`, `message`, `status`, `statusChangedAt`,
`statusChangedBy`. Signed-in requests are in the personal data export and are
deleted on erasure. Requests sent signed out are not linked to any account.

`20261222120000_support_feedback` adds `kind`, `feeling`, `page`, `appVersion`,
`moment`, `screenshotUri` and `screenshotMimeType`. Preview measures count only
`kind: "request"`: feedback has nobody waiting for an answer.

The contact address shown on `/support` comes from the existing
`NEXT_PUBLIC_OPERATOR_CONTACT_EMAIL`; nothing is hard-coded.

## Tests

- `backend/src/tests/support.integration.spec.ts`: storage, receipts, honeypot,
  daily caps (account and address, case-insensitive), operator list and status,
  public status line and ending a broadcast.
- `backend/src/tests/support.controller.http.spec.ts` and
  `notice.controller.http.spec.ts`: public and role-restricted access, `400`
  validation, audit records.
- `web/src/lib/feedback.test.ts` (route, weekly rule) and
  `web/tests/feedback.authenticated.spec.ts` (two taps at 390 and 1366 px, a
  failed send, the switch, the operator's per-page view).
- `web/src/lib/supportForm.test.ts`, `web/src/app/admin/notices/NoticeComposer.test.tsx`.

## Not included

- Answering inside the app (operators answer by email).
- Erasure of a signed-out request by email address on request: handled by an
  operator by hand.

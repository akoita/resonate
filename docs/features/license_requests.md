---
title: "Licence requests (Ask the artist)"
status: partial
owner: "@akoita"
---

# Licence requests (Ask the artist)

Some uses of a song have no fixed price: business use (adverts, films, brands)
and releasing a remix outside Resonate. For those, a person sends the artist a
request, and the artist answers. This is the first slice of
[ADR-LD-12 §5](../strategy/licensed-derivatives-decisions.md) (issue
[#3133](https://github.com/akoita/resonate/issues/3133), epic
[#3132](https://github.com/akoita/resonate/issues/3132)).

ADR-BM-6: revenue line 3 (licensing), protective change. No fee, split or
payout changes; the artist floor of ADR-BM-4 is untouched because nothing is
sold here.

## Who It Is For

- Companies and creators who want to use a song for business.
- Remixers who want to release a remix outside Resonate.
- Artists, and the people who manage an artist profile, who answer.
- Agent developers: business use is no longer a tier an agent can buy.

## Current Capability

- **The Commercial tier is not sold.** One rule,
  `SELF_SERVE_LICENSE_TIERS` (`personal`, `remix`) in
  `backend/src/modules/contracts/stem_license_tier.ts`, is enforced wherever a
  licence is priced or sold: x402 quotes and payment challenges, the storefront
  quote, the producer MCP tools (`stem.quote`, `stem.download`), the agent
  purchase guard, router, DTO and tools, listing intents
  (`POST /metadata/notify-listing`) and the listing indexer.
- A refused purchase or quote answers with the code `license_by_request` (MCP:
  `LICENSE_UNAVAILABLE` with `reason: "license_by_request"`). Quotes carry a
  `byRequest` entry that names the request route.
- **Listings.** A new listing whose intent names the Commercial tier is
  refused. If such a listing still reaches the chain, the indexer stores it as
  `refused`, like a listing of fully AI-generated music: never shown, quoted or
  sold through Resonate. Active Commercial listings that existed before the
  change were stored as `refused` by the migration.
- **People who already hold a Commercial licence keep it**: rank, terms, remix
  export and the right to list a remix for sale are unchanged.
- **Remix export is paused for everyone else.** The `export` action of the
  remix eligibility policy still requires the Commercial tier, which can no
  longer be bought. The locked Export audio button opens the request form
  (kind `release_outside`). An artist's answer does not unlock export; that
  arrives with the "Release anywhere" level
  ([#3136](https://github.com/akoita/resonate/issues/3136)).
- **Requests.** `LicenseUseRequest` rows: who is asking, the project, where it
  will be shown, an optional contact, the artist's one answer (`open` or
  `declined`) and an optional reply. A request is a message: it takes no
  payment and grants no licence.

## How To Use It

| Who | Where | What |
| --- | --- | --- |
| Buyer | Checkout and the stem page, "Business use: by request" | Ask the artist |
| Remixer | Remix Studio, locked Export audio | Ask the artist |
| Artist | `/license-requests`, "About your music" | Open to discuss, or Decline, with a note |
| Asker | `/license-requests`, "Sent by you" | Read the answer |
| Seller | `/artist/listings` | Cancel a hidden Commercial listing that is still open on the chain |

Both sides get a notice (category `service`) that links to `/license-requests`.

## API

All routes need a signed-in account.

| Route | Purpose |
| --- | --- |
| `POST /license-requests` | Send a request (`trackId`, `kind`, `requesterName`, `project`, optional `media`, `contact`) |
| `GET /license-requests/sent` | Requests the caller sent |
| `GET /license-requests/incoming` | Requests about the artists the caller answers for (includes `contact`) |
| `GET /license-requests/incoming/count` | How many wait for the caller's answer |
| `POST /license-requests/:id/answer` | The artist's answer, once (`answer`: `open` or `decline`, optional `reply`) |

Refusals carry a code: `own_track`, `artist_unreachable` (the artist has no
account yet), `already_asked` (one pending request per song, kind and person),
`daily_limit` (10 a day), `fully_ai_not_paid`, `already_answered`.

## Limits

- No payment, quote or licence comes out of a request. The price grid for
  business use is a later slice
  ([#3138](https://github.com/akoita/resonate/issues/3138)), after payee
  verification and legal review.
- No MCP tool files a request for an agent yet. An agent is told that business
  use is by request and where a person can ask.
- A Commercial listing created on the chain before the change stays there
  until it expires or its seller cancels it. Resonate no longer shows or
  quotes it. A purchase made directly on the contract would still be indexed
  under the listing's terms.
- Crates still name the Commercial tier among licence types; a quote for it
  finds no listing.
- The stored `commercialLicenseUsd` column, the pricing-template multiplier and
  the `X402_COMMERCIAL_*` settings are kept but no sale reads them.

## Privacy

`LicenseUseRequest` is in the personal-data export (rows the person sent) and
is deleted with the account, the track or the artist. The contact line is
shown only to the people who answer for the artist.

## Tests

- `backend/src/tests/self_serve_license_tier.spec.ts`
- `backend/src/tests/license-request.integration.spec.ts`
- `backend/src/tests/multi_tier_listing.integration.spec.ts`,
  `mcp.stem.integration.spec.ts`, `payment_router_x402.integration.spec.ts`
  (the refusals at each selling seam)
- `web/src/lib/multiTierListing.test.ts`, `batchRelist.test.ts`,
  `listingCancellation.test.ts`, `web/src/components/stem/StemDetailSections.test.tsx`

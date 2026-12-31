---
title: "Restricted Catalog Visibility"
status: implemented
owner: "@akoita"
---

# Restricted Catalog Visibility

**Status:** `implemented` (#2836) · **Who:** admins, listeners · **Vision:** vision-neutral infrastructure

## What it is for

An admin can mark an artist's catalog **restricted**. Its releases, tracks and
stems are then shown only to accounts with full catalog access. Everyone else
sees the open catalog, and a signed-in account can ask for access.

Who sees restricted artists:

| Viewer | Sees restricted artists |
| --- | --- |
| Signed out | No |
| Signed in, no approved access | No, except an artist they own or manage |
| Approved account | Yes |
| Admin or operator | Yes |

Nothing changes while no artist is restricted (the default).

## How to use it

1. Admin: open **Catalog access** in the sidebar (`/admin/catalog-access`).
2. Choose **Restrict** on an artist, or **Restrict all current artists**
   (artists created later stay open).
   To show one release of a restricted artist to everyone, use **Open to
   everyone** in the **Releases of restricted artists** list (#3163). The
   artist and their other releases stay restricted; **Close** undoes it.
3. Listeners see a banner on Home and Catalog with **Request access**.
4. Admin: **Approve**, **Decline**, or later **Revoke** each request. A change
   takes effect within 30 seconds on every backend instance.
5. The account gets a bell notice for each decision that changes its access
   (`catalog_access_approved`, `catalog_access_declined` or
   `catalog_access_revoked`), which opens the catalog. A banner that is open
   when the notice arrives reloads at once. Only accounts whose id is a
   wallet address have a bell inbox; other accounts get no notice.

## How it works

- `Artist.catalogVisibility` (`public` | `restricted`) and `CatalogAccess`
  (one row per account: `requested` → `approved` / `declined` / `revoked`).
- `Release.openToEveryone` (default false) is the operator's exception: the
  scope shows a release when its artist is visible or this flag is set, and
  tracks and stems follow their release. The artist row itself stays hidden,
  so the artist's page and other releases do. The owner's "Your music is live"
  screen and the "release is live" notice say who can listen from the same two
  fields.
- `CatalogScopeInterceptor` (global) resolves the viewer of each HTTP request,
  from `req.user` or, on public routes, a verified bearer token, and runs the
  handler in an `AsyncLocalStorage` scope.
- The shared Prisma client (`backend/src/db/prisma.ts`) carries a query
  extension (`backend/src/db/catalog_scope.ts`) that ANDs a visibility condition
  into every read (`findUnique/First/Many`, `count`, `aggregate`, `groupBy`) of
  `Artist`, `Release`, `Track`, `Stem`, `StemListing`, `PunchlineDrop`,
  `ShowCampaign` and `CommunityRoom` while the scope is restricted. Writes are
  never narrowed.
- Not scoped: background workers and timers (no request), payment and email
  webhooks, internal service callbacks (`x-internal-service-key`), and media
  byte routes marked `@SkipCatalogScope()` that browsers fetch without a token
  (`<audio>`, `<img>`); those are addressed by ids that only a scoped listing
  hands out.
- Shared caches of catalog results (popularity snapshots, catalog search, the
  session playlist) add the scope to their keys.
- The web client sends the stored session token on calls made without one, so
  public catalog routes answer for the signed-in viewer. Public reads made with
  plain `fetch` outside the shared request helper (Shows campaigns, search,
  stem prices and quotes) add it through `viewerAuthHeaders()` in
  `web/src/lib/api.ts`; a new public read must do the same, or a restricted
  artist's shows and stems vanish for admins and approved accounts too.
- Server-rendered pages have no session (the token lives in the browser), so
  they read the open catalog only. `/shows` and `/drops` re-read their lists
  in the browser once a viewer is signed in (`ShowsExplorer`,
  `DropsBrowseExplorer`), and a campaign page or draft
  edit page the server cannot find is looked up again with the viewer's
  session (`CampaignViewerLookup`) before it says the campaign isn't
  available. A new server-rendered catalog page needs the same treatment.

## Known limits

- A nested `include` of a relation is not narrowed: a visible row that points at
  a restricted one (a public remix of a restricted source) still shows that
  source's title.
- An opened release still names its uploading account where the release read
  includes it (a nested relation), although that account's page stays hidden.
- Raw SQL is not narrowed; raw catalog reads return ids that are then loaded
  through the scoped models.
- Media byte routes stay reachable by id.

## Code

- `backend/src/db/catalog_scope.ts`, `backend/src/modules/catalog_access/`
- `web/src/components/catalog/CatalogAccessNotice.tsx`,
  `web/src/app/admin/catalog-access/page.tsx`
- Tests: `backend/src/tests/catalog_scope.integration.spec.ts`,
  `backend/src/tests/catalog_access.controller.http.spec.ts`

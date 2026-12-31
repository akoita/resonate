# Obsidian Frequency Design System

## Status: `implemented`

## Audience
Developers building or extending the Resonate frontend, UX/product collaborators.

## What It Is

The **Obsidian Frequency (v2)** design system is Resonate's canonical visual language for the web frontend. Since December 2026 it is **quiet dark** ([#3048](https://github.com/akoita/resonate/issues/3048)): soft dark greys, flat fills and two accents, violet for actions and Tomato for sound ([#3057](https://github.com/akoita/resonate/issues/3057)), so album covers are the most colourful thing on every screen.

The system is fully token-driven using the `--r-*` CSS custom property namespace in `web/src/styles/tokens.css`, aliased back to the older `--ds-*` and `--color-*` names. Page refinements live in `web/src/styles/identity-refresh.css` (loaded last in `web/src/app/layout.tsx`).

---

## Design Language

### Roles

| Role | Token | Value | Meaning: where it appears |
|---|---|---|---|
| **Sound** | `--r-play` with `--r-on-play` | `#FF6B4A` Tomato | The act of listening: Play, now playing, playback progress, plus live-event energy (the Shows pledge button and funding meter). |
| **Action** | `--r-primary` with `--r-on-primary` | `#7352FA` violet, white text; hover `--r-primary-hover` `#6442EC` | The other main buttons and selected filters. |
| **Action, as text** | `--r-primary-soft`, `--r-selected` | `#A896FF`; selected background at 16% violet | Links, selected navigation and tabs, focus rings. |
| **Platform** | `--r-surface-*`, `--r-outline*`, `--r-on-surface*` | Greys from `#131313` to `#F5F5F5`, canvas `#171717` | Everything else: headings, labels, icons, cards, secondary buttons, the AI DJ. |

Semantic colours (`--r-success`, `--r-warning`, `--r-error`, `--r-info`) and colours that carry data (song parts, section kinds, stem types) stay. `--r-agent*`, `--r-grad-*` and `--r-glow-*` remain as names for older call sites, but resolve to the flat values above.

> `--color-accent-rgb` is violet, for tints and borders on things you press or select. `--r-neutral-rgb` (`150, 150, 150`) does the same job everywhere else. Tailwind's `*-zinc-*` classes resolve to the same greys.

### Brand layer

The four brand-book colours sit at the top of `tokens.css` as `--brand-*`
tokens (`--brand-jet-black`, `--brand-pure-white`, `--brand-hyacinth-blue`,
`--brand-tomato-red`). Only `--r-play` points at one of them; the
interface violet is tuned from Hyacinth so white text on it is readable. Logo, colour roles,
type and voice are defined in the [brand guide](../brand/README.md).

### Typography

- **Display & UI**: Be Vietnam Pro (`--font-sans`, `--font-display`, `--ds-font-*` all resolve to it; Space Grotesk and Inter retired 2026-11)
- **Studio & tabular**: `var(--font-mono)` (JetBrains Mono) — used for all pricing values, durations, track numbers, smart contract addresses, balances, and metrics

### Key Principles

1. **Covers carry the colour.** The interface around them is grey. The full-screen player draws the song's parts in colours taken from the cover, flat on the canvas.
2. **Tomato is for sound.** Buy, list, follow and publish use the violet fill or a grey button. One Tomato button per view.
3. **Flat.** No decorative gradients, coloured glows or gradient text. A gradient is fine as a scrim that keeps text readable over a photo.
4. **Violet means you can press it, or it is selected.** `--r-primary` is a background and always goes with `--r-on-primary`; for text use `--r-primary-soft`. Headings, labels and icons stay grey.
5. **No hardcoded colors** — all values should reference `--r-*` tokens (or their `--ds-*` aliases). Hardcoded hex outside `tokens.css` / `identity-refresh.css` is discouraged.

---

## Where It Applies

| View | Key Elements |
|---|---|
| Global shell | Sidebar (logo mark + grey active state), topbar, player bar (Tomato play button and progress), flat canvas, scrollbars, focus rings |
| Home | Approved campaign hero, then the "Home v3" shelf system: one `HomeShelf` chrome (kicker, title, one-line description, action, scroll arrows shown only when a row overflows) and one `HomeTile` for feed / Trending Now / Top Artists; a glass Tuner with a Tomato energy meter; Stem Lab channel strips (per-stem accent colours); ticket-style live-event cards with a coral funding bar; AI DJ action circles on feed tiles |
| Player console | Compact action chips + lock-chips, flex-grown queue, no-track empty state |
| Library | Onboarding empty state, mono durations, highlighted "now playing" row |
| Artist page | Cinematic release-art backdrop, real avatar/bio/genres, community rooms with live presence pulses |
| Release detail | Balanced artwork/title hero (responsive clamp), track list, rights panel |
| AI DJ Command Center | Flat muted tiles for moods and moments, Tomato play, "Start with this" CTA |
| Marketplace / Listing Manager | Status-coloured row accent bars, glanceable stat tiles, coral stem-play |
| Shows | Neutral platform (`--color-signal`) with **Tomato** for live energy — the pledge CTA and the funding meter; immersive gallery lightbox (`CampaignGallery`) |

---

## Source Files

| File | Role |
|---|---|
| `web/src/styles/tokens.css` | All `--r-*` and `--ds-*` design tokens (incl. `--r-play*`, `--r-agent*`, elevation) |
| `web/src/styles/quietDark.test.ts` | Guard: violet only through its tokens, readable text and labels |
| `web/src/styles/identity-refresh.css` | Polish layer — chrome, per-page refinements; loaded last in `layout.tsx` |
| `web/src/components/shows/CampaignGallery.tsx` | Immersive gallery lightbox (slideshow + filmstrip) |
| `web/src/app/globals.css` | The list of shared style files, in order; add styles to the file of their page |
| `web/src/styles/base.css`, `app-shell.css` | Reset and buttons; sidebar, top bar and page column |
| `web/src/app/layout.tsx` | JetBrains Mono font import and `--font-mono` variable injection |
| `web/src/styles/home-nextgen.css` | Home page components (hero, catalog snapshot, studio panels; shared with `/catalog`) |
| `web/src/styles/home-v3.css` | Home v3 shelf system — `HomeShelf`, `HomeTile`, Tuner, Stem Lab, ticket cards, studio desk (scoped under `.home-ng`, new class names only) |
| `web/src/styles/stem-pricing.css` | Stem pricing dashboard |
| `web/src/app/aid-1.css` | AI DJ layout, orb, command bar, cards |
| `web/src/app/aid-2.css` | AI DJ finance, taste, history, shared buttons |
| `docs/ui/design.md` | Full design spec and rationale |

---

## How to Use

### Adding a new button
Use `.ui-btn-primary` for the main action, `.ui-btn-ghost` for secondary, and `CollectionPlayButton` for Play:
```css
/* ✅ Correct — inherits from token system */
.my-button { background: var(--r-primary); color: var(--r-on-primary); }

/* ❌ Wrong — never hardcode */
.my-button { background: #FF6B4A; }
```

### Checking a change
`web/src/styles/quietDark.test.ts` fails when a violet value is written outside the tokens, when the button violet is used as text, or when text drops below 4.5:1 on a surface.

### Tabular data (prices, durations, addresses)
```css
.price-value { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
```

---

## Related Docs
- [Design Specification](../../docs/ui/design.md)
- [`tokens.css`](../../web/src/styles/tokens.css)

# Resonate Web — UI and User Guide Standards

> Loaded when working under `web/`. Project-wide rules live in the root
> `AGENTS.md`.

## Browser configuration

- Only values safe to expose to browsers may use the `NEXT_PUBLIC_` prefix.
- Import shared API/configuration constants from their canonical module; do not
  redeclare environment-derived URLs in individual components.

## User-visible changes

When a change materially adds, changes, exposes, hides, or removes something a
listener, artist, producer, curator, or operator can see or do, update the
matching `/help` article in `src/lib/help/articles/` in the same branch.

- Follow the guide's house style in
  `.agents/skills/writing-resonate-user-guide/SKILL.md` (useful, concise,
  structured, illustrated). `src/lib/help/style.test.ts` fails on walls of
  text: restructure into steps, lists, definitions, tables or subsections.
- Write plain-language user guidance without contract names, API routes, or
  database details.
- Keep `keywords`, `appLinks`, `related`, and `status` accurate. Mark partial or
  coming-soon behavior honestly.
- When a public or signed-in screen exists, refresh the relevant image with
  `scripts/capture-help-screenshots.mjs`.
- Run the content-integrity test in `src/lib/help/help.test.ts`; every referenced
  screenshot must exist.
- Pure internal, backend, infrastructure, and refactor changes normally do not
  require a User Guide update.

See `docs/features/user_manual.md` for the full authoring and screenshot guide.

## Translatable text

Shell text (sidebar, top bar) comes from `src/i18n/messages/en.json` through
`useTranslations`; see `docs/features/internationalization.md`. In a file
listed in `src/i18n/hardcodedStrings.test.ts`, add new user-visible text to the
catalog, never inline. Elsewhere, prefer the catalog for new shared-component
text. A new key goes in every catalog (`en.json` and `fr.json`) in the same
change; `catalog.test.ts` fails on a missing one. French follows French
typography: a no-break space before `:` `?` `!` `;` and inside « ».

## UI conventions

Use `window.confirm()` sparingly; prefer the shared `ConfirmDialog` component
for consistent user experience.

## Web platform guidance

Before building or reworking a component, overlay, layout, animation, form,
media control, installable-app behavior, or a performance or accessibility
fix, read `.agents/skills/building-resonate-web-ui/SKILL.md`. It looks the
pattern up in a maintained corpus of current web-platform guides (pinned
version, usage reporting off) and lists where the rules in this file take
precedence. Prefer a native element or API over a hand-rolled one or a new
dependency, with a fallback for browsers that lack it.

## Text renders as text

Catalog, user and model text renders as React children only. `npm run lint`
fails on `dangerouslySetInnerHTML`, `innerHTML`/`outerHTML`, and a markdown
renderer imported outside `src/components/legal/` (`eslint.config.mjs`).

## Animation and idle-cost budget

People leave Resonate open for hours, so an idle tab must stay cheap (#2436).
Keep the visuals; pay for them on the compositor.

- An `infinite` animation may only animate `transform` and `opacity`. Do not
  loop `box-shadow`, `background-*`, `filter`, `width`/`height`, colors, or
  layout properties: each frame repaints that area, and re-blurs anything with
  `backdrop-filter` above it. Pulse a dot with a scaling, fading ring
  (pseudo-element) instead of a growing `box-shadow`; slide a pre-painted
  gradient layer with `translate` instead of animating `background-position`.
- Never animate an element *inside* an `<svg>`. SVG children are not
  composited, so the whole SVG restyles, lays out, and repaints every frame.
  Make the moving part its own `<svg>` or HTML box and animate that.
- Prefer one long iteration over many short ones for always-on loops: every
  iteration fires an `animationiteration` event that wakes the main thread
  (put several cycles in one set of keyframes, as the Home tuner EQ does).
- Do not loop decoration that cannot be seen (a rotation of concentric
  circles), and hold animations still when the thing they illustrate is
  paused (the player marquee stops with playback).
- Off-screen and hidden-tab loops are held still for you: the root layout
  mounts `IdleAnimationGuard` (`src/lib/idleAnimationGuard.ts`), which marks
  any element running an infinite animation with `data-idle-paused` while it
  is out of view, the tab is hidden, or nobody has touched the page for 20 s
  (any input resumes it). Loops named like loading indicators (`spin`,
  `shimmer`, `skeleton`, `loading`, `progress`) keep running while the user is
  idle, so name a new loading loop that way. Pause a loop for your own reasons with
  CSS (`animation-play-state` or a class), never with `Animation.pause()`,
  which would fight the guard.
- Decorative loops also wait for the page to arrive: the guard holds them
  until the document has loaded and gone quiet (`src/lib/pageSettle.ts`), so
  the compositor is not drawing a frame every vsync during the busiest second
  a page has. Loading indicators are exempt, by the same names.
- No `mix-blend-mode` on the shell or anything page-sized. A blend layer is
  composited together with everything behind it, again on every frame in
  which any of that changes. If a texture is wanted, bake it into a
  background.
- Keep `backdrop-filter` off large or full-page containers (#2534). A frame
  that changes anything over a blurred surface recomputes that whole blur,
  however small the change and whatever its stacking context, so one blurred
  page-sized wrapper makes every loop on the page expensive. Blur small chrome
  only, and only where something actually moves behind it. Measure with the
  in-use phase of `npm run perf:idle` (ms per frame).
- Pollers and countdowns use `registerVisibleInterval` from
  `src/lib/visibleInterval.ts`: they pause, or back off, while the tab is
  hidden and catch up once when it returns. `src/lib/visibleIntervalBudget.test.ts`
  fails on a new bare `setInterval`; its allowlist (task-scoped or
  background-critical timers) may only shrink.
- `prefers-reduced-motion: reduce` is handled globally at the end of
  `src/styles/app-notices.css`. Add an `animation: none !important` opt-out there only
  when a loop's final frame is not a sensible resting state.

`src/styles/animationBudget.test.ts` enforces the first rule: it fails on any
new infinite animation that animates a paint/layout property. Its allowlist is
legacy debt and may only shrink. Measure idle cost with `npm run perf:idle`
(see `docs/engineering/idle-cost-harness.md`).

## While music plays

A playing song is the normal state of the app, so what runs then runs for
hours. Measure with `npm run perf:playing` (see
`docs/engineering/playing-cost-harness.md`).

- The song's position changes four times a second and is not in `usePlayer()`.
  Read it with `usePlayerPosition()` (`src/lib/playerPosition.ts`), in the
  smallest component that draws it, never in a page, a list or a shared hook.
  In an event handler, use `usePlayerPositionStore().get()`.
- Do not put a CSS transition on what follows the position: each step would
  keep the page drawing frames.
- A cover in a list or a grid uses `CoverThumb` (`src/components/ui/`), which
  downloads it at the size it is shown.
- A slow decorative loop next to a blurred surface uses `steps()` timing: each
  frame it draws makes the blur redraw.
- State that follows the pointer over a long list (a hover preview) lives in
  its own component, as `CoverPreview` does, so the list does not re-render.

## Load cost

Opening a page is its busiest moment. Keep work that can wait out of it, and
measure with `npm run perf:load` (see `docs/engineering/load-cost-harness.md`).

- A self-contained widget below the first screen that fetches its own data is
  wrapped in `DeferredMount` (`src/components/system/DeferredMount.tsx`) with
  its skeleton as the fallback. It mounts once the page has settled, or as
  soon as it nears the viewport.
- Whatever depends on the stored session must have the same size before and
  after the session is restored. The root layout marks
  `<html data-session="stored">` before first paint; style the pending state
  from it, as `ConnectButton` does, so signed-in opens do not shift the page.
- The wallet library (`viem`, `@zerodev/*`) stays out of what every page loads.
  Use `src/lib/walletOnDemand.ts` there, and `useWalletClient()` only on screens
  that read or write the chain; `useZeroDev()` is enough for the chain id.
- Data effects that depend on the session wait for `sessionChecked` instead
  of running once signed out and again signed in.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Idle-cost harness and animation budget

Status: **implemented** (tooling and guardrail) · Audience: frontend developers,
agents doing perf work · Tracking: [#2436](https://github.com/akoita/resonate/issues/2436)

People leave Resonate open for hours, often on a laptop. A tab that nobody is
touching must cost close to nothing: no continuous repaints, no main-thread
churn, and no polling while it is hidden. This page covers the probe that
measures that, the rule that keeps it true, and the #2436 results.

This is engineering tooling and runtime quality work. It changes nothing a
listener or artist can do; the visuals are meant to look the same.

## Run it

```bash
cd web

# Production build (dev-mode numbers are dominated by compilation and HMR):
NEXT_PUBLIC_MOCK_AUTH=true npm run build
npm start -- -p 3001

npm run perf:idle
IDLE_ROUTES=/,/player IDLE_WINDOW_MS=20000 npm run perf:idle
```

Against localhost the probe needs only the web app. It mocks the API offline:
API calls fail fast, so the app falls back to its offline samples (sample show
campaigns), and one mocked track is loaded into the persistent player and left
**paused**, which matches the #2436 report (Home, signed in, player paused).
Set `IDLE_MOCK_API=false` to measure a real backend. The target always comes
from the environment; never edit a deployment URL into the script.

| Variable | Default | Purpose |
| --- | --- | --- |
| `IDLE_BASE_URL` | `BASE_URL`, then `http://localhost:3001` | Origin to measure |
| `IDLE_ROUTES` | `/,/player,/library,/shows` | Routes, visited by client-side navigation so the player stays mounted |
| `IDLE_SETTLE_MS` | `6000` | Quiet time after navigation before measuring |
| `IDLE_WINDOW_MS` | `10000` | Measured idle window |
| `IDLE_MOCK_API` | `true` on localhost | Mock the API offline |
| `IDLE_API_ORIGIN` | `http://localhost:3000` | API origin to mock |
| `IDLE_SIGNED_IN` | `true` | Inject the E2E mock session (`tests/auth.setup.ts`) |
| `IDLE_OUT_DIR` | `web/build/perf` | JSON output (`idle-latest.json`) |
| `IDLE_IN_USE` | `true` | Run the in-use phase (#2534) |
| `IDLE_IN_USE_MS` | `8000` | In-use window per variant |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE` | Playwright's | Chromium binary override |

## What it measures

For each route, after the settle time, over the idle window:

- **busy %**: main-thread task time divided by wall time (CDP `Performance.getMetrics`).
- **script ms, style recalcs, layouts**: main-thread work during the window.
- **paints/s and viewports/s**: `Paint` trace events and their area, clamped to
  the viewport. 1.0 viewport/s is one full-viewport repaint every second. This
  is what Rendering → Paint flashing shows by eye.
- **infinite animations**: running `document.getAnimations()` with infinite
  iterations, split into on-screen and off-screen targets.
- **heap**: JS heap used at the start and end of the window.
- **hidden**: requests and timer callbacks while the page reports
  `visibilityState === "hidden"`. The probe overrides the property and fires
  `visibilitychange`, which exercises the app's own guards; the browser's real
  background throttling comes on top and is not simulated.
- **reduced motion**: running infinite animations after emulating
  `prefers-reduced-motion: reduce`.
- **in use** (#2534): the pointer moves a few pixels every 500 ms, so the idle
  hold never starts, and the probe reads the compositor time per frame (viz
  `Display::DrawAndSwap`), frames per second and GPU-process CPU %. It runs
  three variants: as built, every loop held, and every `backdrop-filter`
  removed. Read **ms per frame**: headless Chromium composites in software, so
  the GPU process pins one core (~98%) as soon as any loop runs, and its CPU %
  cannot tell a cheap frame from an expensive one.

Headless Chromium rasterizes in software and exposes no GPU process, so the
absolute costs are higher than on a GPU laptop and GPU % is not reported. The
counts and areas carry over. Compare runs only on the same machine and build.

## Animation budget

The rules live in [`web/AGENTS.md`](../../web/AGENTS.md) under "Animation and
idle-cost budget". In short:

- infinite animations move only `transform` and `opacity`;
- nothing animates inside an `<svg>`;
- always-on loops use long iterations, because each `animationiteration` event
  wakes the main thread;
- pollers use `registerVisibleInterval` (`web/src/lib/visibleInterval.ts`);
- `prefers-reduced-motion` is handled globally in `web/src/styles/app-notices.css`.

`web/src/styles/animationBudget.test.ts` enforces the first rule in the unit
suite. It scans every stylesheet and `<style jsx>` block for infinite
animations whose keyframes touch anything but transform/opacity, and fails on
any that is not on its allowlist. It also fails on stale allowlist entries, so
the list can only shrink.

## #2436 results

Measured with this probe on the same container and production build, on
`main` (before) and on the #2436 branch (after). Window 10 s, viewport 1440×900,
signed in, track loaded and paused.

| Route | Busy % | Style recalcs | Layouts | Paints/s | Viewports painted/s | Infinite animations | Hidden: requests | Reduced motion: still running |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Home | 3.00 → 0.86 | 83 → 24 | 62 → 3 | 14.8 → 1.2 | 8.76 → 0.97 | 11 → 9 | 5 → 1 | 1 → 0 |
| Player | 0.36 → 0.49 | 14 → 11 | 0 → 0 | 0 → 0 | 0 → 0 | 3 → 2 | 2 → 0 | 3 → 0 |
| Library | 0.19 → 0.13 | 1 → 0 | 0 → 0 | 0 → 0 | 0 → 0 | 1 → 0 | 2 → 0 | 1 → 0 |
| Shows | 2.53 → 0.36 | 91 → 16 | 0 → 0 | 62.1 → 0 | 11.57 → 0 | 9 → 3 | 3 → 1 | 1 → 0 |

The Home residue (about one viewport per 10 s) is the featured-campaign
rotation, which swaps the hero every 9 s by design. The one hidden request on
Home and Shows is the playback-device heartbeat. It stays on deliberately: the
backend drops a device it has not seen for 45 s, and an agent must still be
able to find a backgrounded player. Player busy % is noise at this level.

What the traces showed, and the fixes:

| Cause | Fix |
| --- | --- |
| Home hero ping ring animated inside the motif `<svg>`: style, layout, and a repaint of the 620px motif every frame, which also re-ran the hero card's `backdrop-filter` and repainted the full document about 9×/s | The ping is its own `<svg>` box animating transform/opacity on the compositor |
| Home hero motif rotated every 28 s, but rotating concentric circles about their centre is invisible | Rotation removed |
| Kicker-dot pulses (Home hero, Shows, artist campaign link) and the AI DJ orb animated `box-shadow`, so each frame repainted their blurred card. The orb pulsed even when the DJ was inactive | Scaling, fading ring on a pseudo-element |
| Shows progress bars animated `background-position`. A later `background` shorthand had reset `background-size`, so the sheen never moved visibly but repainted every bar every frame | Loop removed; the bars render exactly as before |
| Release page `.mesh-gradient-bg` animated `background-position` on a full-viewport fixed layer | Gradients on an oversized layer drifting with a composited translate; the 3–6% alpha blobs now drift together (not in the table: the offline probe has no release to open) |
| Home tuner EQ: 7 bars each firing `animationiteration` every second, each one a main-thread frame | Eight up/down swings per iteration: same motion, 16× fewer events |
| Player title marquee scrolled while playback was paused | Held still while paused |
| Hero auto-rotation, playback-command poll, on-chain balance poll, and crate quote countdown kept running in hidden tabs | `registerVisibleInterval`: paused while hidden (the command poll backs off to 30 s when nothing plays), with one catch-up run on return |
| Reduced motion covered only a few rules | Global kill-switch |

Pixel comparison of frozen frames before and after: Home differs only in text
anti-aliasing (8 px above 16/255), the Shows progress bars are identical, and
the Shows kicker ring differs by about 130 px (at most 27/255), from the
ring-for-shadow substitution.

### Follow-up: off-screen and hidden-tab loops

The first pass made each loop cheap; the second stops paying for loops nobody
can see. `IdleAnimationGuard` (mounted in the root layout, logic in
`web/src/lib/idleAnimationGuard.ts`) finds every element running an infinite
animation, at start-up and through the bubbling `animationstart` event, and
marks it `data-idle-paused` while an IntersectionObserver reports it out of
view (96px margin) or the tab is hidden. One rule in `app-notices.css` maps the
attribute to `animation-play-state: paused` for the element and its
pseudo-elements. It uses an attribute, not `Animation.pause()`, so a
component's own CSS pause (the player marquee) keeps working once the mark is
removed, and it leaves one-shot animations alone.

The remaining bare timers that ran in hidden tabs (Home tuner clock, campaign
countdowns on Shows, marketplace expiry badges, the release-page rights poll,
the playlist sidebar refresh) moved to `registerVisibleInterval`, and
`web/src/lib/visibleIntervalBudget.test.ts` now fails on a new bare
`setInterval`.

Same container, production builds of `main` and the branch, same probe
(the probe now also reports running infinite animations during the hidden
phase):

| Measure | Home | Player | Library | Shows |
| --- | --- | --- | --- | --- |
| Infinite animations still running while hidden | 9 → 0 | 2 → 0 | 0 → 0 | 3 → 0 |
| Home scrolled to the bottom: off-screen loops still running | 9 → 0 | | | |

Scrolling back resumes all of them (11 running, none marked). Visible idle
numbers are unchanged within noise (Home 0.8 → 1.2 paints/s is whether the 9 s
campaign rotation lands once or twice in the 10 s window); on-screen loops
are untouched, so nothing a person can see changes.

### Follow-up: on-screen loops on an untouched page

The owner's laptop pass (Chrome Task Manager, staging, signed in, player
paused) showed the hidden-tab fix working (the tab and the GPU process near 0
once hidden), but on a visible, untouched Home the **GPU process sat at ~97%**
and the tab at ~31% CPU.

The main-thread probe could not see this, because the cost is in the
compositor and GPU process. Reading per-process CPU time instead
(`SystemInfo.getProcessInfo` over CDP, headless Chromium rendering through
SwiftShader) reproduced it: GPU process ~98% on Home. Holding loops one at a
time showed that **any single running loop**, even the 6px kicker-dot ring,
keeps it at 80–98%. A running animation makes the compositor produce a frame
every vsync, and each frame re-composites the whole page, including every
`backdrop-filter` surface (with blur removed, one loop still cost ~50%). So
making each loop cheaper cannot fix this; the frames have to stop.

`IdleAnimationGuard` now also marks loops `data-idle-paused` once nobody has
touched the page for 20 s (pointer, keyboard, wheel, touch or scroll, listened
to in the capture phase). Any input removes the marks and the loops resume
from where they stopped, so someone using the page sees the same motion.
Loops named like loading indicators (`spin`, `shimmer`, `skeleton`,
`loading`, `progress`) keep running while the user is idle, because a frozen
spinner reads as a hang; they are still held off-screen and in hidden tabs.

GPU-process CPU, same container, production build, 1440×900, 8 s windows:

| Route | Untouched, first 10 s | Untouched, after 20 s |
| --- | --- | --- |
| Home | 98.5% | 6.4% |
| Player | 98.9% | 0.0% |
| Shows | 98.1% | 0.0% |
| Library | 1.3% | 0.0% |

Moving the mouse brings Home straight back to the same motion (and cost).

### Remaining

- **Laptop and GPU numbers after the idle hold.** Repeat the Chrome Task
  Manager reading on Home, Player and Shows after leaving the page untouched
  for 30 s. The acceptance criteria also ask for heap and idle FPS.
- **Cost while someone is using the page.** Cut in #2534 (next section). The
  remaining cost is the top bar's blur, the player console's blur on Player,
  and the Home cards' blur, which the owner chose to keep unless a laptop
  reading says otherwise.
- **Allowlisted legacy loops.** The allowlist in `animationBudget.test.ts`
  lists the paint-property loops that remain: loading skeletons, plus active
  states such as live-session pulses, mixer glows, Sonic Radar, and Punchline.
  None runs on idle Home, Player, Library, or Shows, and the guard now holds
  them while off-screen or hidden. Convert them as those surfaces are touched.
- **RAM over time.** The 10 s windows show a flat heap. A 10-minute heap-snapshot
  comparison (AI DJ history, long queues) has not been done.

### Follow-up: while someone is using the page (#2534)

With the pointer moving, loops run (by design) and every frame is composited.
The owner's call was to first isolate the loops from the blurred cards
without a visible change, measure, and only then consider replacing the blur
on the three large cards with a solid tint.

What the in-use phase and per-loop experiments showed:

- **Where a loop sits matters ~5×, its stacking context does not.** One 4px
  test loop in the sidebar cost ~25 ms per frame; the same loop placed over
  the hero card (as a separate fixed overlay, outside the card's stacking
  context) cost ~123 ms, the same as inside it. Any damage over a blurred
  surface makes the compositor recompute that blur. Moving loops into their
  own layers or stacking contexts therefore does not help, so that step was
  not shipped.
- **The expensive blur was the main column itself.** `.app-main`, which holds
  every page, carried `backdrop-filter: blur(32px)` over the whole viewport.
  Every loop on every page sat inside it. Behind it is only the shell's static
  aurora gradient and its 2.5% grain, which a 32px blur leaves looking the
  same. Turning that blur off alone took Home from ~116 to ~60 ms per frame in
  the experiments.
- **The three large cards were not the cost.** Also replacing the blur on the
  Home hero card and the tuner deck brought Home from ~60 to ~51 ms: a visible
  change for ~15%, so it was not done.

Fix: `.app-main` has no `backdrop-filter` (a guard in `animationBudget.test.ts`
keeps it off). Frozen-frame comparison of before and after on Home, Player and
Shows: at most 6/255 per channel, mean under 0.3, from the grain no longer
being blurred away. Before and after screenshots are on #2534.

Same container, production builds of `main` and the branch, `IDLE_ROUTES=/,/player,/shows`,
signed in, track loaded and paused, pointer moving:

| Route | ms per frame, before → after | Frames/s, before → after | Floor: every blur off |
| --- | --- | --- | --- |
| Home | 135 → 55 (−59%) | 7 → 17 | 25 ms |
| Player | 137 → 75 (−45%) | 7 → 13 | 22 ms |
| Shows | 117 → 18 (−84%) | 8 → 50 | 18 ms |

Fewer milliseconds per frame is what a laptop GPU spends less on; in this
container the GPU process stays pinned either way, because it simply draws
more frames. What is left above the floor: on Home, the sticky top bar's
`blur(40px)` (~20 ms) and the hero card; on Player, the floating console's
`blur(40px) saturate(1.8)`. Both are chrome the owner chose to keep blurred.

The laptop check (Chrome Task Manager, GPU process, Home with the mouse
moving) is the acceptance reading; repeat it on staging after a deploy.

## Later readings

The in-use numbers above were taken before the shell's film grain layer was
removed and decorative loops were made to wait for the page to settle. Those
changes, and the same table measured again, are in the
[load-cost harness](load-cost-harness.md): Home is at about 14 ms per frame.

## Related

- [Load-cost harness](load-cost-harness.md): CPU spent in every browser process while a page opens
- [Playing-cost harness](playing-cost-harness.md): what the app costs while music plays

- `web/scripts/measure-idle-cost.mjs`: the probe
- [Home performance harness](home-performance-harness.md): load-time metrics (LCP, CLS, bytes)
- [Accessibility baseline](../features/accessibility_baseline.md): reduced-motion contract

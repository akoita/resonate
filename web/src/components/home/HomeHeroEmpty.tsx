import Link from "next/link";

/**
 * Home hero states that exist alongside the (approved, frozen) featured
 * campaign hero in `app/page.tsx` (#1869):
 *
 * - `HomeHeroSkeleton` — campaigns not loaded yet. Same `.ng-hero` frame, no
 *   text claims, no rail, no CTAs, so the real hero swaps in without layout
 *   shift and nothing invented is ever shown.
 * - `HomeHeroEmpty` — campaigns loaded and none is open for pledges. An honest
 *   invitation to start one instead of sample campaigns dressed up as real,
 *   with the three steps of a show where the campaign rail would sit, so the
 *   hero reads as complete rather than as a missing list.
 *
 * `HomeHeroMotif` is the purely decorative concentric motif shared with the
 * campaign hero. The rings are static and painted once; the ping ring is its
 * own <svg> box so its scale/opacity animation runs on the compositor. An
 * animated element *inside* an SVG forces style, layout and a repaint of the
 * whole motif (and of the blurred card above it) on every frame (#2436).
 *
 * The ping's box is only as large as the ring it draws. It used to be the
 * whole 600-unit motif, mostly empty, and it scales to 2.6×: every frame of
 * the loop then marked an area wider than the hero as changed, including the
 * blurred hero card, which had to be blurred again. The tight box draws the
 * same ring in the same place and never reaches the card.
 */

export function HomeHeroMotif() {
  return (
    <span className="ng-hero__motif" aria-hidden>
      <svg className="ng-hero__motif-rings" viewBox="0 0 600 600" focusable="false">
        <g fill="none" stroke="currentColor" strokeWidth="1">
          <circle cx="300" cy="300" r="60" opacity="0.55" />
          <circle cx="300" cy="300" r="120" opacity="0.40" />
          <circle cx="300" cy="300" r="190" opacity="0.26" />
          <circle cx="300" cy="300" r="270" opacity="0.16" />
          <circle cx="300" cy="300" r="360" opacity="0.08" />
        </g>
        <circle cx="300" cy="300" r="6" fill="currentColor" opacity="0.9" />
      </svg>
      <svg className="ng-hero__motif-ping" viewBox="237.6 237.6 124.8 124.8" focusable="false">
        <circle cx="300" cy="300" r="60" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </span>
  );
}

export function HomeHeroSkeleton() {
  return (
    <div
      className="ng-hero ng-hero--loading"
      aria-busy="true"
      aria-label="Loading featured campaigns"
      role="status"
    >
      <HomeHeroMotif />
      <div className="ng-hero__card ng-hero__card--skeleton" aria-hidden>
        <span className="ng-hero-skeleton__line ng-hero-skeleton__line--kicker" />
        <span className="ng-hero-skeleton__line ng-hero-skeleton__line--title" />
        <span className="ng-hero-skeleton__line ng-hero-skeleton__line--title-short" />
        <span className="ng-hero-skeleton__line ng-hero-skeleton__line--body" />
        <span className="ng-hero-skeleton__line ng-hero-skeleton__line--body-short" />
        <span className="ng-hero-skeleton__actions">
          <span className="ng-hero-skeleton__pill" />
          <span className="ng-hero-skeleton__pill ng-hero-skeleton__pill--secondary" />
        </span>
      </div>
    </div>
  );
}

const SHOW_STEPS: ReadonlyArray<{ title: string; text: string }> = [
  { title: "Propose a show", text: "Pick an artist you love and your city." },
  { title: "Fans pledge", text: "Pledges are held safely until the show is booked." },
  { title: "The show is booked", text: "If it isn't, every backer claims their pledge back." },
];

export function HomeHeroEmpty() {
  return (
    <div className="ng-hero ng-hero--empty">
      <HomeHeroMotif />
      <div className="ng-hero__card">
        <span className="ng-kicker ng-kicker--primary">Resonate Shows</span>
        <h2 className="ng-hero__title">Fans bring the show.</h2>
        <p className="ng-hero__body">
          No shows are open right now. Be the first to bring an artist you love
          to your city.
        </p>
        <div className="ng-hero__actions">
          <Link href="/shows/create" className="ng-btn ng-btn--primary">
            <span className="ms-icon" data-fill="1" aria-hidden>rocket_launch</span>
            Start a campaign
          </Link>
          <Link href="/shows" className="ng-btn ng-btn--glass">
            Browse shows
          </Link>
        </div>
      </div>
      <ol className="ng-hero__steps" aria-label="How a show comes together">
        {SHOW_STEPS.map((step, index) => (
          <li key={step.title} className="ng-hero__step">
            <span className="ng-hero__step-index" aria-hidden>
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="ng-hero__step-copy">
              <strong>{step.title}</strong>
              <span>{step.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

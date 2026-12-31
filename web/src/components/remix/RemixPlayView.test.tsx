import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  HOLD_ORIGINAL_UNAVAILABLE,
  HoldOriginalButton,
  MoodPad,
  RemixPlayView,
  SurpriseHistory,
  type RemixPlayViewProps,
} from "./RemixPlayView";
import { testTranslator } from "../../i18n/testTranslator";

const tRemix = testTranslator("Remix");

const noop = () => undefined;

function render(overrides: Partial<RemixPlayViewProps> = {}): string {
  return renderToStaticMarkup(
    <RemixPlayView
      peaks={[0.2, 0.8, 0.5]}
      durationSec={180}
      getPositionSec={() => 0}
      status="idle"
      onToggle={noop}
      onSeek={noop}
      activeVibeId={null}
      suggestedVibeId="lofi"
      auditioningVibeId={null}
      onAuditionVibe={noop}
      onApplyVibe={noop}
      mood={{ x: 0, y: 0 }}
      onMoodChange={noop}
      surpriseHistory={[]}
      onSurprise={noop}
      onReturnToRoll={noop}
      holdOriginal={{ available: true, holding: false, onHoldChange: noop }}
      onOpenStudio={noop}
      primary={<button type="button">Render mix</button>}
      locked={false}
      {...overrides}
    />,
  );
}

describe("RemixPlayView (#2944)", () => {
  it("shows every vibe but No effects, with the suggested one marked", () => {
    const html = render();
    for (const label of ["Slowed + reverb", "Sped up", "Lo-fi", "Dreamy", "Club"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("No effects");
    expect(html).toContain("remix-play-vibe remix-play-vibe--lofi is-suggested");
    expect(html).toContain('aria-label="Play with the suggested vibe"');
  });

  it("marks the active vibe instead of a suggestion", () => {
    const html = render({ activeVibeId: "club", suggestedVibeId: null });
    expect(html).toMatch(/aria-pressed="true" class="remix-play-vibe remix-play-vibe--club is-active"/);
    expect(html).not.toContain("Try this first");
    expect(html).toContain('aria-label="Play"');
  });

  it("shows the audition and a loading waveform", () => {
    const html = render({ auditioningVibeId: "dreamy", peaks: null });
    expect(html).toContain("Listening…");
    expect(html).toContain("remix-play-wave-loading");
  });

  it("locks every control on a published remix", () => {
    const html = render({ locked: true });
    expect(html).toContain('aria-disabled="true"');
    expect(html.match(/<button type="button" disabled=""/g)?.length).toBeGreaterThanOrEqual(5);
  });
});

describe("HoldOriginalButton (#2947)", () => {
  it("says why it is unavailable", () => {
    const html = renderToStaticMarkup(
      <HoldOriginalButton available={false} holding={false} onHoldChange={noop} />,
    );
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("original full mix isn&#x27;t in this session");
    expect(tRemix(HOLD_ORIGINAL_UNAVAILABLE)).toMatch(/nothing to compare/);
  });

  it("is pressed while held", () => {
    const html = renderToStaticMarkup(
      <HoldOriginalButton available holding onHoldChange={noop} />,
    );
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Hearing the original");
  });
});

describe("MoodPad (#2945)", () => {
  it("is a keyboard slider with plain value text", () => {
    const html = renderToStaticMarkup(
      <MoodPad value={{ x: -0.8, y: -0.6 }} locked={false} onChange={noop} />,
    );
    expect(html).toContain('role="slider"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("Chill and dark");
    expect(html).toContain("left:10%");
    expect(html).toContain("top:80%");
  });
});

describe("SurpriseHistory (#2946)", () => {
  it("shows the latest roll and earlier ones to go back to", () => {
    const html = renderToStaticMarkup(
      <SurpriseHistory
        history={[
          { vibeId: "club", shapeId: null, beat: null },
          { vibeId: "lofi", shapeId: "short", beat: null },
        ]}
        locked={false}
        onReturn={noop}
      />,
    );
    expect(html).toContain("Rolled: Club");
    expect(html).toContain("Earlier rolls (1)");
    expect(html).toContain("Lo-fi · Short edit");
  });
});

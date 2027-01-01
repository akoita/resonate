import { describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RemixSectionGrid } from "../../lib/api";
import {
  identityBlocks,
  structureEditState,
  structureTimeline,
  type RemixStructureBlock,
} from "../../lib/remixStructure";
import {
  applyPaint,
  blockActionResult,
  blockMenuEntries,
  isRepeatBlock,
  laneColumns,
  nextMenuIndex,
  sectionPlaceLabel,
  slicePeaks,
  laneHasFx,
  normalizeSections,
  peaksToSvgPath,
  sectionColumnLabels,
  sectionMask,
  timelineSeconds,
  toggleInSet,
  tilePeaks,
  stemTypeNote,
  type LaneBeat,
  type LanePart,
  type LaneStem,
} from "./remixLaneModel";
import { LaneBlockMenu, PartLaneRow } from "./RemixLaneRows";
import { LaneFxRow, LaneProStrip } from "./RemixLaneTools";
import { RemixSessionLanes, type RemixSessionLanesProps } from "./RemixSessionLanes";

const SECTION = 16; // 8 bars at 120 BPM

function barsGrid(firstSpan: number, count = 4): RemixSectionGrid {
  const sections = [{ startSec: 0, endSec: firstSpan }];
  for (let i = 1; i < count; i += 1) {
    const start = firstSpan + (i - 1) * SECTION;
    sections.push({ startSec: start, endSec: start + SECTION });
  }
  return {
    kind: "bars",
    sections,
    sectionSeconds: SECTION,
    durationSeconds: sections[sections.length - 1].endSec,
    bpm: 120,
  };
}

function timeGrid(): RemixSectionGrid {
  return {
    kind: "time",
    sections: [
      { startSec: 0, endSec: 16 },
      { startSec: 16, endSec: 32 },
      { startSec: 32, endSec: 48 },
      { startSec: 48, endSec: 70 },
    ],
    sectionSeconds: 16,
    durationSeconds: 70,
    bpm: null,
  };
}

function stem(overrides: Partial<LaneStem> = {}): LaneStem {
  return {
    stemId: "stem-drums",
    name: "Drums",
    type: "drums",
    muted: false,
    soloed: false,
    soloedOut: false,
    gainDb: null,
    sections: null,
    peaks: [0.2, 0.8, 0.5, 1],
    ...overrides,
  };
}

const noop = () => undefined;

function render(overrides: Partial<RemixSessionLanesProps> = {}): string {
  return renderToStaticMarkup(
    <RemixSessionLanes
      stems={[stem()]}
      grid={barsGrid(16)}
      durationSec={null}
      getPositionSec={() => null}
      playing={false}
      loopSectionIndex={null}
      disabled={false}
      onToggleMute={noop}
      onToggleSolo={noop}
      onGainChange={noop}
      onSetSections={noop}
      onSeek={noop}
      onLoopSection={noop}
      {...overrides}
    />,
  );
}

function countMatches(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}

describe("sectionColumnLabels", () => {
  it("labels a short leading section as the pickup and counts bars after it", () => {
    expect(sectionColumnLabels(barsGrid(4, 4))).toEqual([
      "Pickup",
      "1",
      "9",
      "17",
    ]);
  });

  it("counts bars from the first section when it is (nearly) full", () => {
    expect(sectionColumnLabels(barsGrid(16, 4))).toEqual(["1", "9", "17", "25"]);
    // 0.8 × section is still a full first section, not a pickup.
    expect(sectionColumnLabels(barsGrid(12.8, 3))).toEqual(["1", "9", "17"]);
  });

  it("treats a leading section just under 0.75 × section as a pickup", () => {
    expect(sectionColumnLabels(barsGrid(11.9, 3))).toEqual(["Pickup", "1", "9"]);
  });

  it("labels time grids with each section's start time", () => {
    expect(sectionColumnLabels(timeGrid())).toEqual([
      "0:00",
      "0:16",
      "0:32",
      "0:48",
    ]);
  });
});

describe("peaksToSvgPath", () => {
  it("returns an empty path for no peaks", () => {
    expect(peaksToSvgPath([], 100, 40)).toBe("");
  });

  it("mirrors each peak around the center line and closes the shape", () => {
    const path = peaksToSvgPath([0.5, 1], 100, 40);
    expect(path).toBe("M0 20 L25 10 L75 0 L100 20 L75 40 L25 30 Z");
  });

  it("clamps out-of-range and non-finite peaks", () => {
    const path = peaksToSvgPath([2, -1, Number.NaN], 30, 10);
    expect(path).toBe("M0 5 L5 0 L15 5 L25 5 L30 5 L25 5 L15 5 L5 10 Z");
  });
});

describe("paint helpers", () => {
  it("treats null or stale masks as all-on working masks", () => {
    expect(sectionMask(null, 3)).toEqual([true, true, true]);
    expect(sectionMask([false], 3)).toEqual([true, true, true]);
    const original = [true, false, true];
    const copy = sectionMask(original, 3);
    copy[0] = false;
    expect(original).toEqual([true, false, true]);
  });

  it("normalizes an all-on mask to null", () => {
    expect(normalizeSections([true, true])).toBeNull();
    expect(normalizeSections([true, false])).toEqual([true, false]);
  });

  it("applies a paint value to one section", () => {
    expect(applyPaint(null, 3, 1, false)).toEqual([true, false, true]);
    expect(applyPaint([true, false, true], 3, 1, true)).toBeNull();
    expect(applyPaint([false, false, true], 3, 0, false)).toEqual([
      false,
      false,
      true,
    ]);
    // Out-of-range index leaves the mask untouched.
    expect(applyPaint([true, false], 2, 5, true)).toEqual([true, false]);
  });
});

describe("timelineSeconds", () => {
  it("prefers the explicit duration and falls back to the grid", () => {
    expect(timelineSeconds(90, barsGrid(16))).toBe(90);
    expect(timelineSeconds(null, barsGrid(16))).toBe(64);
    expect(timelineSeconds(0, barsGrid(16))).toBe(64);
    expect(timelineSeconds(null, null)).toBeNull();
  });
});

describe("RemixSessionLanes", () => {
  it("renders one pressed cell per section when the mask is null (all on)", () => {
    const html = render();
    expect(countMatches(html, /remix-lane-cell /g)).toBe(4);
    expect(countMatches(html, /aria-label="Drums: section \d on"/g)).toBe(4);
    expect(html).not.toContain("remix-lane-cell-off");
  });

  it("reflects a partial mask in the cells", () => {
    const html = render({
      stems: [stem({ sections: [true, false, false, true] })],
    });
    expect(html).toContain('aria-label="Drums: section 1 on"');
    expect(html).toContain('aria-label="Drums: section 2 off"');
    expect(html).toContain('aria-label="Drums: section 3 off"');
    expect(html).toContain('aria-label="Drums: section 4 on"');
    expect(countMatches(html, /remix-lane-cell-off/g)).toBe(2);
  });

  it("positions sections proportionally to time", () => {
    const html = render({ grid: barsGrid(4, 3) }); // 4 + 16 + 16 = 36s
    expect(html).toMatch(/left:11\.1\d*%;width:44\.4\d*%/);
    expect(html).toContain(">Pickup</span>");
  });

  it("dims muted and soloed-out rows but not active ones", () => {
    const html = render({
      stems: [
        stem({ stemId: "a", name: "Drums", muted: true }),
        stem({ stemId: "b", name: "Bass", soloedOut: true }),
        stem({ stemId: "c", name: "Keys" }),
      ],
    });
    expect(countMatches(html, /remix-lane-row-dimmed/g)).toBe(2);
    expect(html).toContain('data-stem-id="a"');
    expect(html).toContain("muted by solo");
    expect(html).toMatch(/aria-pressed="true" aria-label="Mute Drums"/);
  });

  it("uses a neutral gain slider with a dB readout", () => {
    const html = render({ stems: [stem({ gainDb: 2.5 })] });
    expect(html).toContain('aria-label="Drums gain in decibels"');
    expect(html).toContain("accent-ds-primary");
    expect(html).toContain("+2.5 dB");
  });

  it("shows no ruler or cells when there is no grid", () => {
    const html = render({ grid: null, durationSec: 120 });
    expect(html).not.toContain("remix-lane-ruler");
    expect(html).not.toContain("remix-lane-cell");
    expect(html).not.toContain("All on");
    expect(html).toContain("remix-lane-waveform");
    expect(html).toContain("remix-lane-seek");
  });

  it("shows a loading bar until peaks arrive", () => {
    const html = render({ stems: [stem({ peaks: null })] });
    expect(html).toContain("remix-lane-waveform-loading");
    expect(html).not.toContain('class="pointer-events-none absolute inset-0 h-full w-full remix-lane-waveform"');
  });

  it("highlights the looped section across the lanes", () => {
    const html = render({ loopSectionIndex: 1 });
    expect(html).toContain("remix-lane-loop-band");
    expect(html).toMatch(
      /aria-pressed="true" aria-label="Loop section 2 \(starts 0:16[^"]*\)"/,
    );
    expect(html).toContain('title="Section 2 · starts 0:16 · Looks like a verse · click to loop"');
    expect(render()).not.toContain("remix-lane-loop-band");
  });

  it("disables edits but keeps solo and loop available", () => {
    const html = render({ disabled: true });
    expect(html).toMatch(/aria-label="Mute Drums"[^>]*disabled/);
    expect(html).not.toMatch(/aria-label="Solo Drums"[^>]*disabled/);
    expect(html).toMatch(/aria-label="Drums: section 1 on" disabled/);
    expect(html).not.toMatch(/aria-label="Loop section 1[^"]*"[^>]*disabled/);
  });
});

describe("per-lane FX (#1897)", () => {
  it("shows a collapsed FX toggle only when effects are editable", () => {
    const html = render({ onFxChange: noop });
    expect(html).toMatch(
      /<button[^>]*aria-expanded="false"[^>]*aria-label="Effects for Drums"[^>]*>/,
    );
    expect(html).not.toContain("remix-lane-fx-dot");
    expect(html).not.toContain('class="mt-1 flex flex-col gap-1');
    expect(render()).not.toContain("remix-lane-fx-toggle");
  });

  it('spells the toggle out as "Effects", never "FX" (#1905)', () => {
    const html = render({ onFxChange: noop });
    expect(html).toMatch(/aria-label="Effects for Drums"[^>]*>Effects<\/button>/);
    expect(html).not.toMatch(/>FX</);
  });

  it("marks a stem with non-default fx with a dot", () => {
    const html = render({
      onFxChange: noop,
      stems: [stem({ fx: { space: 0, echo: 0.35, tone: 0 } })],
    });
    expect(html).toContain("remix-lane-fx-dot");
    expect(html).toContain('aria-label="Effects for Drums (on)"');
    expect(laneHasFx(undefined)).toBe(false);
    expect(laneHasFx({ space: 0, echo: 0, tone: 0 })).toBe(false);
    expect(laneHasFx({ tone: -0.2 })).toBe(true);
  });

  it("disables the FX toggle under the published lock", () => {
    const html = render({ onFxChange: noop, disabled: true });
    expect(html).toMatch(/<button[^>]*aria-label="Effects for Drums"[^>]*disabled=""/);
  });

  it("reveals Space, Echo and Tone sliders with plain labels", () => {
    const html = renderToStaticMarkup(
      <LaneFxRow
        id="fx-row"
        stem={{ stemId: "stem-vox", name: "Vocals", fx: { echo: 0.35, tone: -0.25 } }}
        disabled={false}
        onFxChange={noop}
      />,
    );
    expect(html).toContain('aria-label="Vocals effects"');
    expect(html).toContain('aria-label="Vocals space (Dry to Roomy)"');
    expect(html).toContain('aria-label="Vocals echo (None to Lots)"');
    expect(html).toContain('aria-label="Vocals tone (Darker to Brighter)"');
    expect(html).toContain('aria-valuetext="35%"');
    expect(html).toContain('aria-valuetext="Darker 25%"');
    expect(countMatches(html, /type="range"/g)).toBe(3);
    expect(html).not.toMatch(/type="range"[^>]*disabled=""/);

    const locked = renderToStaticMarkup(
      <LaneFxRow
        id="fx-row"
        stem={{ stemId: "stem-vox", name: "Vocals" }}
        disabled
        onFxChange={noop}
      />,
    );
    expect(countMatches(locked, /type="range"[^>]*disabled=""/g)).toBe(3);
  });

  it("toggles one stem's FX row open state", () => {
    const open = toggleInSet(new Set(), "a");
    expect([...open]).toEqual(["a"]);
    expect([...toggleInSet(open, "a")]).toEqual([]);
  });
});

describe("Pro channel strip and badge (#1903)", () => {
  type HostElement = ReactElement<Record<string, unknown>>;
  function hostElements(node: ReactNode): HostElement[] {
    if (Array.isArray(node)) return node.flatMap(hostElements);
    if (!isValidElement(node)) return [];
    const element = node as HostElement;
    if (typeof element.type === "function") {
      return hostElements((element.type as (props: unknown) => ReactNode)(element.props));
    }
    return [element, ...hostElements(element.props.children as ReactNode)];
  }

  it("shows a 'Pro' badge for saved Pro settings while Pro is off", () => {
    const off = render({
      onFxChange: noop,
      stems: [stem({ name: "Bass", pro: { eqLow: 3, eqMid: 0, eqHigh: 0, pan: -0.3 } })],
    });
    expect(off).toContain("remix-lane-pro-badge");
    expect(off).toContain('title="Pro EQ/pan/punch active — turn on Pro to edit"');
    // The FX dot stays about the FX row's own effects.
    expect(off).not.toContain("remix-lane-fx-dot");

    const on = render({
      onFxChange: noop,
      proMode: true,
      onProChange: noop,
      stems: [stem({ name: "Bass", pro: { eqLow: 3, eqMid: 0, eqHigh: 0, pan: -0.3 } })],
    });
    expect(on).not.toContain("remix-lane-pro-badge");
    expect(on).toContain("remix-lane-fx-dot");
    // No badge without Pro settings; the lane keeps its height with Pro off.
    expect(render({ onFxChange: noop, stems: [stem({ pro: { eqLow: 0, eqMid: 0, eqHigh: 0, pan: 0 } })] })).not.toContain(
      "remix-lane-pro",
    );
  });

  it("adds the Pro strip to the FX row only in Pro mode", () => {
    const withPro = renderToStaticMarkup(
      <LaneFxRow
        id="fx-row"
        stem={{ stemId: "stem-bass", name: "Bass", pro: { eqLow: 3, eqMid: -4.5, pan: -0.3, punch: 0.4 } }}
        disabled={false}
        onFxChange={noop}
        onProChange={noop}
      />,
    );
    expect(withPro).toContain('aria-label="Bass Pro channel strip"');
    expect(withPro).toContain('aria-label="Bass EQ Low 200 Hz"');
    expect(withPro).toContain('aria-label="Bass EQ Mid 1 kHz"');
    expect(withPro).toContain('aria-label="Bass EQ High 4 kHz"');
    expect(withPro).toContain('aria-label="Bass pan"');
    expect(withPro).toContain('aria-valuetext="+3 dB"');
    expect(withPro).toContain('aria-valuetext="\u22124.5 dB"');
    expect(withPro).toContain('aria-valuetext="0 dB"');
    expect(withPro).toContain('aria-valuetext="L 30"');
    expect(withPro).toContain('aria-label="Bass punch compressor"');
    expect(withPro).toContain('aria-valuetext="40%"');
    expect(withPro).toMatch(/min="0" max="1" step="0.01"/);
    expect(withPro).toMatch(/min="-12" max="12" step="0.5"/);
    expect(withPro).toMatch(/min="-1" max="1" step="0.01"/);
    expect(countMatches(withPro, /type="range"/g)).toBe(3 + 5);

    const withoutPro = renderToStaticMarkup(
      <LaneFxRow
        id="fx-row"
        stem={{ stemId: "stem-bass", name: "Bass", pro: { eqLow: 3 } }}
        disabled={false}
        onFxChange={noop}
      />,
    );
    expect(withoutPro).not.toContain("Pro channel strip");
    expect(countMatches(withoutPro, /type="range"/g)).toBe(3);
  });

  it("reports edits and double-click resets to 0", () => {
    const onProChange = vi.fn();
    const elements = hostElements(
      LaneProStrip({
        stem: { stemId: "stem-bass", name: "Bass", pro: { eqLow: 3, eqMid: 0, eqHigh: 0, pan: 0.2 } },
        disabled: false,
        onProChange,
      }),
    );
    const slider = (label: string) =>
      elements.find(
        (element) => element.type === "input" && element.props["aria-label"] === label,
      )!;
    (slider("Bass EQ High 4 kHz").props.onChange as (event: unknown) => void)({
      target: { value: "-6.5" },
    });
    expect(onProChange).toHaveBeenLastCalledWith("stem-bass", "eqHigh", -6.5);
    (slider("Bass pan").props.onChange as (event: unknown) => void)({
      target: { value: "-0.3" },
    });
    expect(onProChange).toHaveBeenLastCalledWith("stem-bass", "pan", -0.3);
    (slider("Bass EQ Low 200 Hz").props.onDoubleClick as () => void)();
    expect(onProChange).toHaveBeenLastCalledWith("stem-bass", "eqLow", 0);
    // Already at 0: a double-click reports nothing.
    onProChange.mockClear();
    (slider("Bass EQ Mid 1 kHz").props.onDoubleClick as () => void)();
    expect(onProChange).not.toHaveBeenCalled();
  });

  it("notes that a set punch is bypassed in a preview without AudioWorklet (#1903 S6b)", () => {
    vi.stubGlobal("AudioWorkletNode", undefined);
    try {
      const strip = (punch: number) =>
        renderToStaticMarkup(
          <LaneProStrip stem={{ stemId: "s", name: "Bass", pro: { punch } }} disabled={false} onProChange={noop} />,
        );
      expect(strip(0.5)).toContain("remix-lane-pro-punch-note");
      expect(strip(0)).not.toContain("remix-lane-pro-punch-note");
      vi.stubGlobal("AudioWorkletNode", class {});
      expect(strip(0.5)).not.toContain("remix-lane-pro-punch-note");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("locks the strip under the published lock", () => {
    const html = renderToStaticMarkup(
      <LaneProStrip stem={{ stemId: "s", name: "Bass" }} disabled onProChange={noop} />,
    );
    expect(countMatches(html, /type="range"[^>]*disabled=""/g)).toBe(5);
  });
});

describe("structure blocks (#1899)", () => {
  const grid = barsGrid(16, 4); // 4 × 16 s = 64 s
  const blocks: RemixStructureBlock[] = [
    { section: 0 },
    { section: 1 },
    { section: 1 },
    { section: 3, fadeIn: true, fadeOut: true },
  ];
  const timeline = structureTimeline(grid, blocks);
  const state = structureEditState(grid, { blocks }, {});

  function renderBlocks(overrides: Partial<RemixSessionLanesProps> = {}): string {
    return render({
      grid,
      timeline,
      structureState: state,
      onBlockAction: noop,
      stems: [stem({ peaks: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8] })],
      ...overrides,
    });
  }

  it("lays out one column per block, sized by timeline duration", () => {
    const html = renderBlocks();
    expect(countMatches(html, /remix-lane-block-header /g)).toBe(4);
    expect(countMatches(html, /remix-lane-cell /g)).toBe(4);
    // Block 3 (the repeat) sits at 25–50 % of the 64 s timeline.
    expect(html).toContain("left:25%;width:25%");
    expect(html).toContain('aria-label="Drums: section 4 on"');
    expect(laneColumns(grid, null).map((column) => column.section)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(laneColumns(grid, timeline)).toBe(timeline.segments);
  });

  it("names each column after its source section, marking repeats and fades", () => {
    const html = renderBlocks();
    expect(html).toContain('title="Repeat of bar 9"');
    expect(countMatches(html, /remix-lane-repeat-mark/g)).toBe(1);
    expect(html).toContain(
      'aria-label="Loop section 3 (starts 0:32, repeat of bar 9, looks like a verse)"',
    );
    expect(html).toContain(
      'aria-label="Loop section 4 (starts 0:48, fades in, fades out, looks like a drop)"',
    );
    expect(html).toContain('◢</span><span class="text-zinc-400">25</span>');
    expect(html).toMatch(/remix-lane-section-bar[^"]*"><\/span><span aria-hidden="true" title="Fades out"[^>]*>◣<\/span><\/button>/);
    expect(isRepeatBlock(timeline.segments, 2)).toBe(true);
    expect(isRepeatBlock(timeline.segments, 1)).toBe(false);
    expect(sectionPlaceLabel(barsGrid(4, 3), 0)).toBe("the pickup");
    expect(sectionPlaceLabel(timeGrid(), 2)).toBe("the section at 0:32");
  });

  it("draws each block's slice of the source waveform", () => {
    const html = renderBlocks();
    expect(countMatches(html, /remix-lane-block-waveform/g)).toBe(4);
    // 8 buckets over 64 s: 16 s = 2 buckets.
    const peaks = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
    expect(slicePeaks(peaks, 64, 16, 32)).toEqual([0.3, 0.4]);
    expect(slicePeaks(peaks, 64, 48, 64)).toEqual([0.7, 0.8]);
    // A sliver still draws one bucket; nothing for empty input.
    expect(slicePeaks(peaks, 64, 63.9, 64)).toEqual([0.8]);
    expect(slicePeaks([], 64, 0, 16)).toEqual([]);
    expect(slicePeaks(peaks, 0, 0, 16)).toEqual([]);
    // The identity order keeps the single full-lane waveform.
    const plain = render({ grid, stems: [stem()] });
    expect(plain).not.toContain("remix-lane-block-waveform");
    expect(plain).toContain("remix-lane-waveform");
  });

  it("loops a block over its timeline span", () => {
    const html = renderBlocks({ loopSectionIndex: 3 });
    expect(html).toMatch(/remix-lane-loop-band[^"]*" style="left:75%;width:25%"/);
  });

  it("offers a section menu per block, locked when published", () => {
    const html = renderBlocks();
    expect(countMatches(html, /aria-haspopup="menu"/g)).toBe(4);
    expect(html).toContain('aria-label="Section options for bar 1"');
    expect(html).toContain('aria-label="Section options for bar 9 (repeat)"');
    expect(html).toMatch(/aria-haspopup="menu" aria-expanded="false"/);
    expect(renderBlocks({ disabled: true })).toMatch(
      /aria-label="Section options for bar 1"[^>]*disabled=""/,
    );
    // No handler, no menu.
    expect(render({ grid })).not.toContain("aria-haspopup");
  });

  it("disables refused menu entries with a plain reason", () => {
    const first = blockMenuEntries(state, 0, grid);
    expect(first.map((entry) => entry.label)).toEqual([
      "Repeat this section",
      "Remove",
      "Move earlier",
      "Move later",
      "Fade in",
      "Fade out",
      "Build-up",
    ]);
    expect(first.find((entry) => entry.action === "earlier")).toMatchObject({
      enabled: false,
      reason: "This is already the first section",
    });
    expect(
      blockMenuEntries(state, 3, grid).find((entry) => entry.action === "later"),
    ).toMatchObject({ enabled: false, reason: "This is already the last section" });
    expect(blockMenuEntries(state, 3, grid).slice(4)).toMatchObject([
      { action: "fade_in", checked: true, enabled: true },
      { action: "fade_out", checked: true, enabled: true },
      { action: "build_up", checked: false, enabled: true },
    ]);
    const single = structureEditState(grid, { blocks: [{ section: 2 }] }, {});
    expect(
      blockMenuEntries(single, 0, grid).find((entry) => entry.action === "remove"),
    ).toMatchObject({ enabled: false, reason: "The song needs at least one section" });
    // Two passes = 128 s, already at the 2 × 64 s cap: any repeat is over.
    const long = structureEditState(
      grid,
      { blocks: [...identityBlocks(4), ...identityBlocks(4)] },
      {},
    );
    expect(blockMenuEntries(long, 0, grid)[0]).toMatchObject({
      action: "repeat",
      enabled: false,
      reason: "That would make the remix more than twice as long as the original.",
    });
  });

  it("runs menu actions through the structure ops", () => {
    expect(
      blockActionResult(state, 1, "later", grid)!.blocks.map((block) => block.section),
    ).toEqual([0, 1, 1, 3]);
    expect(
      blockActionResult(state, 0, "later", grid)!.blocks.map((block) => block.section),
    ).toEqual([1, 0, 1, 3]);
    expect(blockActionResult(state, 0, "fade_in", grid)!.blocks[0]).toEqual({
      section: 0,
      fadeIn: true,
    });
    expect(blockActionResult(state, 0, "earlier", grid)).toBeNull();
  });

  it("toggles a build-up (#1908) and refuses past the build-up cap", () => {
    const built = blockActionResult(state, 2, "build_up", grid)!;
    expect(built.blocks[2]).toEqual({ section: 1, buildUp: true });
    expect(built.structure?.schemaVersion).toBe("remix-structure/v2");
    expect(
      blockMenuEntries({ ...state, blocks: built.blocks }, 2, grid).find(
        (entry) => entry.action === "build_up",
      ),
    ).toMatchObject({ checked: true, enabled: true });
    const full = structureEditState(
      grid,
      {
        blocks: Array.from({ length: 25 }, (_, index) => ({
          section: index % 2,
          ...(index < 24 ? { buildUp: true } : {}),
        })),
      },
      {},
    );
    expect(
      blockMenuEntries(full, 24, grid).find((entry) => entry.action === "build_up"),
    ).toMatchObject({
      enabled: false,
      reason: "A remix can have at most 24 build-ups",
    });
  });

  it("renders an accessible menu with checkable fades and inert refused entries", () => {
    const html = renderToStaticMarkup(
      <LaneBlockMenu
        id="menu"
        label="Options for bar 1"
        entries={blockMenuEntries(state, 0, grid)}
        onSelect={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain('role="menu"');
    expect(html).toContain('aria-label="Options for bar 1"');
    expect(countMatches(html, /role="menuitem"/g)).toBe(4);
    expect(countMatches(html, /role="menuitemcheckbox"/g)).toBe(3);
    expect(countMatches(html, /aria-checked="false"/g)).toBe(3);
    expect(countMatches(html, /tabindex="-1"/g)).toBe(7);
    expect(html).toMatch(
      /role="menuitem" aria-disabled="true" tabindex="-1" title="This is already the first section"/,
    );
    expect(html).toContain("Move earlier");
  });

  it("moves through menu entries with the arrow keys, wrapping", () => {
    expect(nextMenuIndex("ArrowDown", -1, 6)).toBe(0);
    expect(nextMenuIndex("ArrowDown", 5, 6)).toBe(0);
    expect(nextMenuIndex("ArrowUp", 0, 6)).toBe(5);
    expect(nextMenuIndex("ArrowUp", -1, 6)).toBe(5);
    expect(nextMenuIndex("Home", 3, 6)).toBe(0);
    expect(nextMenuIndex("End", 0, 6)).toBe(5);
    expect(nextMenuIndex("a", 0, 6)).toBeNull();
    expect(nextMenuIndex("ArrowDown", 0, 0)).toBeNull();
  });
});

describe("Beat lane (#1902)", () => {
  function laneBeat(overrides: Partial<LaneBeat> = {}): LaneBeat {
    return {
      kitLabel: "808",
      muted: false,
      soloed: false,
      soloedOut: false,
      gainDb: -4.5,
      blocks: null,
      peaks: [0.1, 0.9, 0.2, 0.8],
      durationSec: 52,
      ...overrides,
    };
  }
  /** The markup of the beat row. */
  const beatRow = (html: string) =>
    html.slice(html.indexOf('data-stem-id="remix-beat"'));

  it("appears under the stems only when a beat exists", () => {
    expect(render()).not.toContain("remix-lane-beat");
    const html = render({ beat: laneBeat() });
    expect(html.indexOf('data-stem-id="remix-beat"')).toBeGreaterThan(
      html.indexOf('data-stem-id="stem-drums"'),
    );
  });

  it("has a strip with name, kit, mute, solo and level, and no FX toggle", () => {
    const row = beatRow(render({ beat: laneBeat(), onFxChange: () => undefined }));
    expect(row).toContain(">Beat</div>");
    expect(row).toContain("808 kit");
    expect(row).toContain('aria-label="Mute Beat"');
    expect(row).toContain('aria-label="Solo Beat"');
    expect(row).toContain('aria-label="Beat level in decibels"');
    expect(row).toContain("-4.5 dB");
    expect(row).not.toContain("remix-lane-fx-toggle");
    expect(row).toContain("remix-lane-beat-waveform");
    // The waveform spans the timeline it covers (52 of the 64 s shown).
    expect(row).toContain("width:81.25%");
  });

  it("shows one cell per block from beat.blocks", () => {
    const row = beatRow(render({ beat: laneBeat({ blocks: [true, false, true, true] }) }));
    expect(countMatches(row, /remix-lane-cell /g)).toBe(4);
    expect(row).toMatch(/aria-pressed="false"[^>]*aria-label="Beat: section 2 off"/);
    expect(row).toMatch(/aria-pressed="true"[^>]*aria-label="Beat: section 1 on"/);
    // A stale mask shows every block on.
    const stale = beatRow(render({ beat: laneBeat({ blocks: [false] }) }));
    expect(countMatches(stale, /remix-lane-cell-off/g)).toBe(0);
  });

  it("reflects mute and solo state, and loads its waveform", () => {
    const muted = beatRow(render({ beat: laneBeat({ muted: true }) }));
    expect(muted).toContain("remix-lane-row-dimmed");
    expect(muted).toMatch(/aria-pressed="true"[^>]*aria-label="Mute Beat"/);
    const soloedOut = beatRow(render({ beat: laneBeat({ soloedOut: true }) }));
    expect(soloedOut).toContain("muted by solo");
    const soloed = beatRow(render({ beat: laneBeat({ soloed: true }) }));
    expect(soloed).toMatch(/aria-pressed="true"[^>]*aria-label="Solo Beat"/);
    const loading = beatRow(render({ beat: laneBeat({ peaks: null }) }));
    expect(loading).toContain("remix-lane-waveform-loading");
  });

  it("locks edits when disabled (solo stays available)", () => {
    const row = beatRow(render({ beat: laneBeat(), disabled: true }));
    expect(row).toMatch(/<button[^>]*disabled=""[^>]*remix-lane-mute/);
    expect(row).toMatch(/<input[^>]*disabled=""[^>]*remix-lane-gain/);
    expect(row).not.toMatch(/<button[^>]*disabled=""[^>]*remix-lane-solo/);
  });
});

describe("AI part lanes (#1901)", () => {
  function lanePart(overrides: Partial<LanePart> = {}): LanePart {
    return {
      partId: "bass-1",
      name: "AI Bass",
      takeLabel: "Take 2 · 4 bars",
      muted: false,
      soloed: false,
      soloedOut: false,
      gainDb: -2,
      blocks: null,
      cellNotes: [null, null, null, null],
      spans: [
        { outStartSec: 0, outEndSec: 16, fadeOut: false },
        { outStartSec: 16, outEndSec: 32, fadeOut: false },
      ],
      loopSec: 8,
      peaks: [0.2, 0.9, 0.4, 0.7],
      ...overrides,
    };
  }
  const partRow = (html: string) => html.slice(html.indexOf('data-stem-id="remix-part:bass-1"'));

  it("follows the beat lane, one row per part, AI-labelled", () => {
    const html = render({
      beat: {
        kitLabel: "808",
        muted: false,
        soloed: false,
        soloedOut: false,
        gainDb: 0,
        blocks: null,
        peaks: null,
        durationSec: 64,
      },
      parts: [lanePart(), lanePart({ partId: "keys-1", name: "AI Keys" })],
    });
    expect(html.indexOf('data-stem-id="remix-part:bass-1"')).toBeGreaterThan(
      html.indexOf('data-stem-id="remix-beat"'),
    );
    expect(html.indexOf('data-stem-id="remix-part:keys-1"')).toBeGreaterThan(
      html.indexOf('data-stem-id="remix-part:bass-1"'),
    );
    const row = partRow(html);
    expect(row).toContain(">AI Bass</span>");
    expect(row).toMatch(/remix-lane-ai-badge[^>]*>AI</);
    expect(row).toContain("Take 2 · 4 bars");
    expect(row).toContain('aria-label="Mute AI Bass"');
    expect(row).toContain('aria-label="Solo AI Bass"');
    expect(row).toContain('aria-label="AI Bass level in decibels"');
    expect(row).toContain("-2.0 dB");
    expect(row).not.toContain("remix-lane-fx-toggle");
  });

  it("tiles the take's loop over each span it plays", () => {
    const row = partRow(render({ parts: [lanePart()] }));
    expect(countMatches(row, /remix-lane-part-waveform/g)).toBe(2);
    // Without a decoded take, a plain span bar marks where it plays.
    const loading = partRow(render({ parts: [lanePart({ peaks: null })] }));
    expect(countMatches(loading, /remix-lane-part-span/g)).toBe(2);
    expect(tilePeaks([0.1, 0.9], 16, 8)).toEqual([0.1, 0.9, 0.1, 0.9]);
    // A span that cuts the loop ends mid-way.
    expect(tilePeaks([0.1, 0.5, 0.9, 0.3], 6, 8)).toEqual([0.1, 0.5, 0.9]);
    expect(tilePeaks([0.5], 1000, 1, 10)).toHaveLength(10);
    expect(tilePeaks([], 16, 8)).toEqual([]);
  });

  it("toggles its blocks like the beat, with pickup cells inert and explained", () => {
    const row = partRow(
      render({
        grid: barsGrid(4),
        parts: [
          lanePart({
            blocks: [true, true, false, true],
            cellNotes: ["No AI part in the pickup.", null, null, null],
          }),
        ],
      }),
    );
    expect(row).toMatch(/aria-disabled="true"[^>]*aria-label="AI Bass: section 1 — No AI part in the pickup\."/);
    expect(row).toContain("remix-lane-cell-inert");
    expect(row).toMatch(/aria-pressed="false"[^>]*aria-label="AI Bass: section 3 off"/);
    expect(row).toMatch(/aria-pressed="true"[^>]*aria-label="AI Bass: section 2 on"/);
  });

  type HostElement = ReactElement<Record<string, unknown>>;
  function hostElements(node: ReactNode): HostElement[] {
    if (Array.isArray(node)) return node.flatMap(hostElements);
    if (!isValidElement(node)) return [];
    const element = node as HostElement;
    if (typeof element.type === "function") {
      return hostElements((element.type as (props: unknown) => ReactNode)(element.props));
    }
    return [element, ...hostElements(element.props.children as ReactNode)];
  }

  it("opens other takes and asks to remove (the editor confirms)", () => {
    const onTryOtherTakes = vi.fn();
    const onRemove = vi.fn();
    const onToggleMute = vi.fn();
    const elements = hostElements(
      PartLaneRow({
        part: lanePart(),
        disabled: false,
        timelineStyle: undefined,
        totalSec: 64,
        onToggleMute,
        onToggleSolo: vi.fn(),
        onGainChange: vi.fn(),
        onTryOtherTakes,
        onRemove,
        cells: null,
      }),
    );
    const button = (label: string) =>
      elements.find(
        (element) =>
          element.type === "button" &&
          (element.props["aria-label"] === label || element.props.children === label),
      );
    (button("Try other takes")?.props.onClick as () => void)();
    (button("Remove AI Bass")?.props.onClick as () => void)();
    (button("Mute AI Bass")?.props.onClick as () => void)();
    expect(onTryOtherTakes).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onToggleMute).toHaveBeenCalledTimes(1);
  });

  it("locks edits when published, saying why (solo stays available)", () => {
    const row = partRow(
      render({
        parts: [lanePart()],
        disabled: true,
        onTryOtherTakes: () => undefined,
        onRemovePart: () => undefined,
      }),
    );
    expect(row).toMatch(/<button[^>]*disabled=""[^>]*title="Published remixes are locked"[^>]*remix-lane-part-takes/);
    expect(row).toMatch(/<button[^>]*disabled=""[^>]*remix-lane-part-remove/);
    expect(row).not.toMatch(/<button[^>]*disabled=""[^>]*remix-lane-solo/);
    expect(row).toContain("Take 2 · 4 bars");
    expect(partRow(render({ parts: [lanePart({ takeLabel: null })] }))).toContain(
      "Take unavailable",
    );
  });
});

describe("stemTypeNote (#2949)", () => {
  it("drops the type when the name already says it", () => {
    expect(stemTypeNote("Vocals", "vocals")).toBeNull();
    expect(stemTypeNote("Lead Vocal", "vocals")).toBeNull();
    expect(stemTypeNote("Drums", "drums")).toBeNull();
    expect(stemTypeNote("Lead Vocal · B", "vocals")).toBeNull();
  });

  it("keeps the type when the name doesn't say it", () => {
    expect(stemTypeNote("Main", "vocals")).toBe("vocals");
    expect(stemTypeNote("Track 3", "other")).toBe("other");
    expect(stemTypeNote("Anything", "  ")).toBeNull();
    expect(stemTypeNote("Monkey loop", "key")).toBe("key");
    expect(stemTypeNote("Bass Guitar DI", "bass guitar")).toBeNull();
  });
});

describe("section kinds (#2941)", () => {
  it("colours cells, names sections in the ruler and shows a legend", () => {
    const html = render();
    expect(html).toContain('data-section-kind="intro"');
    expect(html).toMatch(/remix-lane-section-kind text-sky-200">Intro</);
    expect(html).toMatch(/remix-lane-cell-on bg-sky-500\/30/);
    expect(html).toContain("Sections, guessed from how loud they are:");
  });

  it("lets the artist's outro cue name the last section", () => {
    const html = render({ cueSpans: { intro: null, outro: { startSec: 48, endSec: 64 } } });
    expect(html).toContain('aria-label="Loop section 4 (starts 0:48, your outro cue)"');
  });

  it("keeps plain sections and no legend without waveforms", () => {
    const html = render({ stems: [stem({ peaks: null })] });
    expect(html).not.toContain("remix-lane-section-legend");
    expect(html).toContain('data-section-kind="section"');
  });
});

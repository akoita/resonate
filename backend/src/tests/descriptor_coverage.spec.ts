import {
  buildDescriptorCoverageReport,
  descriptorCoverageBucket,
  UNKNOWN_CATALOG_SOURCE,
} from "../modules/descriptors/descriptor_coverage";

describe("catalog genre coverage (#2777)", () => {
  it("puts a track in one bucket from its stored families", () => {
    expect(descriptorCoverageBucket(null)).toBe("untagged");
    expect(descriptorCoverageBucket([])).toBe("noFamily");
    // Ids outside the vocabulary say nothing about the genre.
    expect(descriptorCoverageBucket(["not-a-family"])).toBe("noFamily");
    // "African" or "World" alone is the generic case the spike singled out.
    expect(descriptorCoverageBucket(["african", "world"])).toBe("genericOnly");
    expect(descriptorCoverageBucket(["electronic"])).toBe("genericOnly");
    // One narrow family is enough.
    expect(descriptorCoverageBucket(["african", "afrobeats", "world"])).toBe("knownFamily");
    expect(descriptorCoverageBucket(["hip-hop"])).toBe("knownFamily");
  });

  it("counts by catalog source, with shares out of tagged tracks", () => {
    const report = buildDescriptorCoverageReport(
      [
        { source: "direct_upload", families: ["hip-hop"] },
        { source: "direct_upload", families: [] },
        { source: "direct_upload", families: ["world"] },
        { source: "direct_upload", families: null },
        { source: "trusted_source", families: ["jazz"] },
        { source: null, families: ["pop"] },
        { source: "  ", families: [] },
      ],
      new Date("2026-12-01T12:00:00Z"),
    );
    expect(report.generatedAt).toBe("2026-12-01T12:00:00.000Z");
    expect(report.total).toMatchObject({ tracks: 7, untagged: 1, noFamily: 2, genericOnly: 1, knownFamily: 3 });
    expect(report.total.noFamilyShare).toBeCloseTo(2 / 6);
    expect(report.total.noOrGenericShare).toBeCloseTo(3 / 6);
    expect(report.bySource.map((row) => row.source)).toEqual(["direct_upload", UNKNOWN_CATALOG_SOURCE, "trusted_source"]);
    expect(report.bySource[0]).toMatchObject({ tracks: 4, untagged: 1, noFamily: 1, genericOnly: 1, knownFamily: 1 });
    expect(report.bySource[0].noFamilyShare).toBeCloseTo(1 / 3);
    expect(report.bySource[1]).toMatchObject({ tracks: 2, noFamily: 1, knownFamily: 1, noFamilyShare: 0.5 });
    expect(report.trigger).toEqual({ threshold: 0.05, noFamilyAboveThreshold: true, noOrGenericAboveThreshold: true });
  });

  it("reads the spike's trigger only from tagged tracks", () => {
    const covered = buildDescriptorCoverageReport([
      ...Array.from({ length: 19 }, () => ({ source: "direct_upload", families: ["rock"] })),
      { source: "direct_upload", families: [] },
    ]);
    // 1 in 20 is exactly 5%: not "more than a few percent".
    expect(covered.total.noFamilyShare).toBeCloseTo(0.05);
    expect(covered.trigger.noFamilyAboveThreshold).toBe(false);

    const untaggedOnly = buildDescriptorCoverageReport([{ source: "direct_upload", families: null }]);
    expect(untaggedOnly.total).toMatchObject({ tracks: 1, untagged: 1, noFamilyShare: null, noOrGenericShare: null });
    expect(untaggedOnly.trigger.noFamilyAboveThreshold).toBe(false);

    const empty = buildDescriptorCoverageReport([]);
    expect(empty.total.tracks).toBe(0);
    expect(empty.bySource).toEqual([]);
  });

  it("keeps no track or genre text in the report", () => {
    const report = buildDescriptorCoverageReport([{ source: "direct_upload", families: ["hip-hop"] }]);
    expect(JSON.stringify(report)).not.toContain("hip-hop");
  });
});

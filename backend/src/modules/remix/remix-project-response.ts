import type { RemixEligibilityResult } from "./remix-eligibility.service";
import { readStoredAiTarget } from "./remix-generation.provider";
import { parseRemixCues } from "./remix-cues";
import { parseRemixAutomation } from "./remix-automation";
import { parseRemixMashup } from "./remix-mashup";
import { stemsExportState } from "./remix-stems";
import { deriveSectionGrid, parseGridOverride } from "./remix-arrangement";
import { readStoredRemixFx } from "./remix-fx";
import type { RemixProjectEntitlements } from "./remix-entitlements";
import {
  resolveStoredRemixStructure,
  structureBlockCount,
  structureTimeline,
} from "./remix-structure";
import { readStoredRemixBeat } from "./remix-beat";
import { readStoredRemixParts, toPartTakeResponse } from "./remix-parts";
import type { RemixProjectWithStems } from "./remix-project.types";
import { leadSourceStems } from "./remix-project-access";
import { djExportState } from "./remix-draft-metadata";

export function toRemixProjectResponse(
  project: RemixProjectWithStems,
  eligibility?: RemixEligibilityResult,
  entitlements?: RemixProjectEntitlements,
) {
  const sectionGrid = deriveSectionGrid(
    leadSourceStems(project).map((stem) => ({
      audioFeatures: stem.stem.audioFeatures,
    })),
    parseGridOverride(project.gridOverride),
  );
  // Structure blocks (#1899), read tolerantly against the current grid
  // (over-cap rows read as null, exactly as the render fails open).
  const structure = resolveStoredRemixStructure(
    project.structure,
    sectionGrid,
  ).structure;
  return {
    id: project.id,
    creatorUserId: project.creatorUserId,
    sourceTrackId: project.sourceTrackId,
    title: project.title,
    status: project.status,
    mode: project.mode,
    licenseType: project.licenseType,
    licenseId: project.licenseId,
    prompt: project.prompt,
    generationProvider: project.generationProvider,
    generationJobId: project.generationJobId,
    generationMetadata: project.generationMetadata,
    attribution: project.attribution,
    exportPolicy: project.exportPolicy,
    // Variation AI target (#1882); null = whole-track default.
    aiTarget: readStoredAiTarget(project.aiTarget),
    // Shared effects recipe (#1897); null = untouched.
    effects: readStoredRemixFx(project.effects),
    // Structure blocks (#1899); null = the original section order.
    structure,
    // Beat maker (#1902); null = no beat. A stale per-block list reads as
    // null (on everywhere), exactly as the render fails open.
    beat: readStoredRemixBeat(
      project.beat,
      sectionGrid ? structureBlockCount(sectionGrid, structure) : null,
    ),
    // AI part lanes (#1901), read tolerantly: a part whose take is not a
    // completed take of this project with its role is dropped; a stale
    // per-block list reads as on-everywhere, like the beat.
    parts: readStoredRemixParts(
      project.parts,
      sectionGrid ? structureBlockCount(sectionGrid, structure) : null,
      project.partTakes,
    ),
    // Newest first, at most the per-project cap; no storage URIs (the
    // audio streams through the owner-only take audio endpoint).
    partTakes: project.partTakes.map(toPartTakeResponse),
    // Cue and loop points (#2540); null = none.
    cues: parseRemixCues(project.cues),
    // Automation lanes (#2541); null = none.
    automation: parseRemixAutomation(
      project.automation,
      project.stems.map((stem) => stem.stemId),
    ),
    // Whether the current draft can be exported as a DJ extended version
    // (its recorded grid fits the cues); `reason` says why not.
    djExport: djExportState(project),
    // Whether the current draft has stems to export (#2550).
    stemsExport: stemsExportState(project),
    policyVersion: project.policyVersion,
    publishedReleaseId: project.publishedReleaseId,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    source: {
      trackId: project.sourceTrackId,
      trackTitle: project.sourceTrack.title,
      releaseId: project.sourceTrack.release.id,
      releaseTitle: project.sourceTrack.release.title,
      artistName:
        project.sourceTrack.artist ??
        project.sourceTrack.release.primaryArtist ??
        null,
      rightsRoute:
        project.sourceTrack.rightsRoute ??
        project.sourceTrack.release.rightsRoute ??
        null,
      contentStatus: project.sourceTrack.contentStatus,
    },
    // Mashups (#2558): the second source and how it is conformed to A;
    // null for a single-source project.
    secondarySource:
      project.secondarySourceTrackId && project.secondarySourceTrack
        ? {
            trackId: project.secondarySourceTrackId,
            trackTitle: project.secondarySourceTrack.title,
            releaseId: project.secondarySourceTrack.release.id,
            releaseTitle: project.secondarySourceTrack.release.title,
            artistName:
              project.secondarySourceTrack.artist ??
              project.secondarySourceTrack.release.primaryArtist ??
              null,
            rightsRoute:
              project.secondarySourceTrack.rightsRoute ??
              project.secondarySourceTrack.release.rightsRoute ??
              null,
            contentStatus: project.secondarySourceTrack.contentStatus,
          }
        : null,
    mashup: project.secondarySourceTrackId
      ? parseRemixMashup(project.mashup)
      : null,
    stems: project.stems.map((stem) => ({
      stemId: stem.stemId,
      // Which source the stem comes from (#2558).
      sourceTrackId: stem.stem.trackId,
      type: stem.stem.type,
      title: stem.stem.title,
      audioFeatures: stem.stem.audioFeatures ?? null,
      role: stem.role,
      gainDb: stem.gainDb,
      muted: stem.muted,
      arrangement: stem.arrangement,
    })),
    // Section grid (#1314): served with the project so the studio, PATCH
    // validation, and the render worker all agree on one derivation —
    // clients never re-derive boundaries themselves.
    sectionGrid,
    // Derived output timeline (#1899), served like the grid so the studio
    // and the render share one derivation; the grid's sections in order
    // when there is no structure, null without a grid.
    timeline: sectionGrid
      ? structureTimeline(sectionGrid, structure?.blocks ?? null)
      : null,
    ...(eligibility ? { eligibility } : {}),
    // Entitlements (#1903): Remix Studio Pro mode, decided server-side so
    // the client never hard-codes it.
    ...(entitlements ? { entitlements } : {}),
  };
}

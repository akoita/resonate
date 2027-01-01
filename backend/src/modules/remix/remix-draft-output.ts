import { CREATOR_PROFILE_TYPE } from "../artist/creator-profile";
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { toPrismaBytes } from "../../db/bytes";
import { EventBus } from "../shared/event_bus";
import { assertNoKeptLyria4PilotTake } from "./lyria4-accompaniment-job.service";
import { RemixEligibilityService } from "./remix-eligibility.service";
import { StorageProvider } from "../storage/storage_provider";
import { UPLOAD_RIGHTS_POLICY_VERSION } from "../rights/upload-rights-policy";
import { djCuesSidecar, djExtendedPlan, parseDraftGrid, parseRemixCues } from "./remix-cues";
import { renderDjExtended } from "./remix-dj-export";
import { StoredZipWriter, storeZip } from "../shared/store_zip";
import { parseRenderedStems, stemsManifest } from "./remix-stems";
import { readStoredRemixFx, REMIX_FX_DSP_VERSION } from "./remix-fx";
import { RemixEntitlementsService } from "./remix-entitlements";
import { readStoredRemixStructure, REMIX_STRUCTURE_DSP_VERSION } from "./remix-structure";
import { readStoredRemixBeat, REMIX_BEAT_DSP_VERSION } from "./remix-beat";
import { readStoredRemixStretch } from "./remix-stretch";
import { readRenderedParts, REMIX_PARTS_DSP_VERSION } from "./remix-parts";
import { AI_DISCLOSURE_VERSION, deriveRemixAiDisclosure } from "../catalog/ai-disclosure.policy";
import {
  DJ_EXPORT_UNAVAILABLE_MESSAGES,
  REMIX_PUBLISH_RIGHTS_REASON,
  REMIX_PUBLISH_RIGHTS_SOURCE,
  type RemixDraftAudio,
  type RemixDraftExport,
  type RemixExportVariant,
  type RemixStreamedExport,
  STEMS_EXPORT_UNAVAILABLE_MESSAGES,
} from "./remix-project.types";
import { loadProject } from "./remix-project-access";
import {
  assertDraftMarkedForRelease,
  audioExtensionForMimeType,
  currentDraftVersionKey,
  draftGroundingFromMetadata,
  draftMimeTypeFromMetadata,
  draftMimeTypeFromUri,
  draftOutputUriFromMetadata,
  exportAiDisclosure,
  groundingAiGenerated,
  groundingWithAiParts,
  normalizeMetadataObject,
  previousDraftsFromMetadata,
  remixGenerationStatusFromMetadata,
  sanitizeDownloadFilename,
} from "./remix-draft-metadata";
import { toRemixProjectResponse } from "./remix-project-response";
import {
  projectEntitlements,
  checkProjectEligibility,
  loadOwnedProject,
  publishDenialEvents,
} from "./remix-project-checks";

/** What leaves the studio: publishing a draft, exporting it and playing it back. */
export class RemixDraftOutput {
  constructor(
    private readonly eligibilityService: RemixEligibilityService,
    private readonly eventBus: EventBus,
    private readonly storageProvider: StorageProvider,
    private readonly entitlements: RemixEntitlementsService,
  ) {}

  /**
   * Publishes a completed draft as a catalog remix release (#1196, E2).
   * Eligibility is re-checked here — the creation-time decision is explicitly
   * not trusted (consent flips and quarantines must block publication) — and
   * publish_resonate is enforced on top of `allowed`, since the policy
   * distinguishes the two. The release is created behind a conditional
   * status claim so a double publish can never create two releases.
   */
  async publishProject(userId: string, projectId: string) {
    const project = await loadOwnedProject(userId, projectId);

    if (project.status !== "draft") {
      throw new ConflictException({
        code:
          project.status === "published"
            ? "already_published"
            : "project_not_draft",
        message:
          project.status === "published"
            ? "This remix project is already published."
            : `Only draft projects can be published (status: ${project.status}).`,
        ...(project.publishedReleaseId
          ? { releaseId: project.publishedReleaseId }
          : {}),
      });
    }

    const generationStatus = remixGenerationStatusFromMetadata(
      project.generationMetadata,
    );
    const outputUri = draftOutputUriFromMetadata(project.generationMetadata);
    if (generationStatus !== "completed" || !outputUri) {
      throw new ConflictException({
        code: "draft_not_completed",
        message:
          "Only a completed draft can be published. Generate a draft and wait for it to finish first.",
        generationStatus: generationStatus ?? "none",
      });
    }

    const stemIds = project.stems.map((stem) => stem.stemId);
    const eligibility = await checkProjectEligibility(this.eligibilityService,
      userId,
      project,
      stemIds,
    );
    if (!eligibility.allowed) {
      publishDenialEvents(this.eventBus,
        { userId, sourceTrackId: project.sourceTrackId, stemIds },
        eligibility,
      );
      throw new ForbiddenException({
        message: "Publishing this remix is not allowed for its source",
        eligibility,
      });
    }
    if (!eligibility.allowedActions.includes("publish_resonate")) {
      throw new ForbiddenException({
        message:
          "Publishing on Resonate is not part of the allowed actions for this remix",
        eligibility,
      });
    }
    // #2602: generated audio is not published unmarked.
    assertDraftMarkedForRelease(project.generationMetadata);
    // #2980/#2981: projects with a kept Lyria 4 private pilot take stay private.
    await assertNoKeptLyria4PilotTake(project.id);

    // #2682: the artists' approvals of this exact version travel with the
    // release's provenance.
    const approvalVersionKey = currentDraftVersionKey(project);
    const artistApprovals = approvalVersionKey
      ? await prisma.remixApprovalRequest.findMany({
          where: {
            remixProjectId: project.id,
            versionKey: approvalVersionKey,
            status: "approved",
          },
          select: { id: true, sourceArtistId: true, decidedAt: true },
          orderBy: { decidedAt: "asc" },
        })
      : [];

    const audioBytes = await this.storageProvider.download(outputUri);
    if (!audioBytes) {
      throw new ConflictException({
        code: "draft_output_missing",
        message:
          "The draft audio could not be loaded from storage. Regenerate the draft and try again.",
      });
    }

    const metadata = normalizeMetadataObject(project.generationMetadata);
    const output = normalizeMetadataObject(metadata.output);
    const renderMetadataRecord = normalizeMetadataObject(metadata.renderMetadata);
    const renderedEffects = readStoredRemixFx(renderMetadataRecord.effects);
    // #1898: the time-stretch stage the render (or conditioning mix) ran.
    const renderedStretch = renderedEffects
      ? readStoredRemixStretch(renderMetadataRecord.stretch)
      : null;
    const conditioningRecord = normalizeMetadataObject(
      metadata.conditioningEffects,
    );
    const conditioningEffects = readStoredRemixFx(conditioningRecord.effects);
    const conditioningStretch = conditioningEffects
      ? readStoredRemixStretch(conditioningRecord.stretch)
      : null;
    // #1899: lineage records what the render recorded (no grid range check —
    // the render already resolved sections against its grid).
    const renderedStructure = readStoredRemixStructure(
      renderMetadataRecord.structure,
      null,
    );
    const conditioningStructureRecord = normalizeMetadataObject(
      metadata.conditioningStructure,
    );
    const conditioningStructure = readStoredRemixStructure(
      conditioningStructureRecord.structure,
      null,
    );
    // #1902: the beat the render mixed in / the conditioning audio carried
    // (no block-count check — the render already resolved it).
    const renderedBeat = readStoredRemixBeat(renderMetadataRecord.beat, null);
    const conditioningBeatRecord = normalizeMetadataObject(
      metadata.conditioningBeat,
    );
    const conditioningBeat = readStoredRemixBeat(
      conditioningBeatRecord.beat,
      null,
    );
    // #1901: the AI parts the render mixed in / the conditioning audio
    // carried (recorded lineage, not the possibly-edited live project).
    const renderedParts = readRenderedParts(renderMetadataRecord.parts);
    const conditioningPartsRecord = normalizeMetadataObject(
      metadata.conditioningParts,
    );
    const conditioningParts = readRenderedParts(conditioningPartsRecord.parts);
    const aiParts = renderedParts.length > 0 || conditioningParts.length > 0;
    const mimeType =
      draftMimeTypeFromMetadata(project.generationMetadata) ??
      draftMimeTypeFromUri(outputUri);
    // A draft with AI parts is AI-assisted (#1901), even if its recorded
    // grounding predates that rule.
    const grounding = groundingWithAiParts(
      draftGroundingFromMetadata(project.generationMetadata) ?? "prompt_only",
      aiParts,
    );
    // AI integrity (#1164): stem_audio renders contain the licensed source
    // audio itself; everything else is generated and must be disclosed.
    const aiGenerated = groundingAiGenerated(grounding);
    // AI parts (#1901) declare the instruments facet, at least PARTLY.
    const aiDisclosure = deriveRemixAiDisclosure(grounding, { aiParts });
    const addedParts = [
      ...(renderedBeat ? ["beat"] : []),
      ...(renderedParts.length > 0 ? ["ai_part"] : []),
    ];

    // Copy the draft audio into a catalog-owned object so the published
    // release never depends on the draft's working URI.
    const storageResult = await this.storageProvider.upload(
      audioBytes,
      `remix-published-${project.id}${audioExtensionForMimeType(mimeType)}`,
      mimeType,
    );

    const artist = await this.resolveCreatorArtist(userId);
    const sourceArtistId = project.sourceTrack.release.artistId;
    const sourceArtistName =
      project.sourceTrack.artist ??
      project.sourceTrack.release.primaryArtist ??
      null;
    // Mashups (#2558): both sources are credited and recorded, A first.
    const secondaryTrack =
      project.secondarySourceTrackId && project.secondarySourceTrack
        ? project.secondarySourceTrack
        : null;
    const secondaryArtistName = secondaryTrack
      ? (secondaryTrack.artist ?? secondaryTrack.release.primaryArtist ?? null)
      : null;
    const credit = (title: string, artistName: string | null) =>
      `"${title}"${artistName ? ` by ${artistName}` : ""}`;
    const attribution = secondaryTrack
      ? `Mashup of ${credit(project.sourceTrack.title, sourceArtistName)} and ${credit(secondaryTrack.title, secondaryArtistName)}`
      : `Remix of ${credit(project.sourceTrack.title, sourceArtistName)}`;
    const stemTrackById = new Map(
      project.stems.map((stem) => [stem.stemId, stem.stem.trackId]),
    );
    const sources = secondaryTrack
      ? [
          {
            role: "lead" as const,
            trackId: project.sourceTrackId,
            releaseId: project.sourceTrack.release.id,
            artistId: project.sourceTrack.release.artistId,
            trackTitle: project.sourceTrack.title,
            artistName: sourceArtistName,
            stemIds: stemIds.filter(
              (stemId) => stemTrackById.get(stemId) === project.sourceTrackId,
            ),
          },
          {
            role: "secondary" as const,
            trackId: project.secondarySourceTrackId as string,
            releaseId: secondaryTrack.release.id,
            artistId: secondaryTrack.release.artistId,
            trackTitle: secondaryTrack.title,
            artistName: secondaryArtistName,
            stemIds: stemIds.filter(
              (stemId) =>
                stemTrackById.get(stemId) === project.secondarySourceTrackId,
            ),
          },
        ]
      : null;
    const publishedAt = new Date().toISOString();

    // E3 groundwork: enough machine-readable lineage to mint license/
    // lineage records later without reprocessing, plus the AI-disclosure
    // shape (#1164) the release page renders.
    const releaseTrackMetadata = {
      kind: "remix_publish",
      remixProjectId: project.id,
      sourceTrackId: project.sourceTrackId,
      sourceReleaseId: project.sourceTrack.release.id,
      sourceTrackTitle: project.sourceTrack.title,
      sourceArtistName,
      sourceStemIds: stemIds,
      ...(sources
        ? {
            secondarySourceTrackId: project.secondarySourceTrackId,
            sources,
            // #2559: what the published draft's render did with B (from
            // its render metadata, not the live project).
            ...(renderMetadataRecord.mashup
              ? {
                  mashup: renderMetadataRecord.mashup,
                  mashupDspVersion: renderMetadataRecord.mashupDspVersion,
                  ...(renderMetadataRecord.mashupConform
                    ? { mashupConform: renderMetadataRecord.mashupConform }
                    : { mashupSkipped: renderMetadataRecord.mashupSkipped }),
                }
              : {}),
          }
        : {}),
      attribution,
      provider: project.generationProvider,
      mode: project.mode,
      grounding,
      aiGenerated,
      ...(artistApprovals.length > 0
        ? {
            artistApprovals: artistApprovals.map((row) => ({
              approvalRequestId: row.id,
              sourceArtistId: row.sourceArtistId,
              versionKey: approvalVersionKey,
              approvedAt: row.decidedAt?.toISOString() ?? null,
            })),
          }
        : {}),
      ...(Array.isArray(metadata.sourceArrangement)
        ? { sourceArrangement: metadata.sourceArrangement }
        : {}),
      // #1897: the effects recipe the published draft was rendered with
      // (from its render metadata, not the possibly-edited live project).
      ...(renderedEffects
        ? {
            effects: renderedEffects,
            effectsDspVersion:
              typeof renderMetadataRecord.effectsDspVersion === "string"
                ? renderMetadataRecord.effectsDspVersion
                : REMIX_FX_DSP_VERSION,
            // #1903: the Pro EQ/pan mapping, when the render recorded one.
            ...(typeof renderMetadataRecord.effectsProDspVersion === "string"
              ? {
                  effectsProDspVersion:
                    renderMetadataRecord.effectsProDspVersion,
                }
              : {}),
            // #1903 S6b: the punch compressor mapping, when recorded.
            ...(typeof renderMetadataRecord.effectsDynDspVersion === "string"
              ? {
                  effectsDynDspVersion:
                    renderMetadataRecord.effectsDynDspVersion,
                }
              : {}),
            ...(renderedStretch ? { stretch: renderedStretch } : {}),
          }
        : {}),
      // Audio-conditioned drafts (#1897): the recipe that shaped the audio
      // the model conditioned on.
      ...(conditioningEffects
        ? {
            conditioningEffects: {
              effects: conditioningEffects,
              effectsDspVersion:
                typeof conditioningRecord.effectsDspVersion === "string"
                  ? conditioningRecord.effectsDspVersion
                  : REMIX_FX_DSP_VERSION,
              ...(typeof conditioningRecord.effectsProDspVersion === "string"
                ? {
                    effectsProDspVersion:
                      conditioningRecord.effectsProDspVersion,
                  }
                : {}),
              ...(typeof conditioningRecord.effectsDynDspVersion === "string"
                ? {
                    effectsDynDspVersion:
                      conditioningRecord.effectsDynDspVersion,
                  }
                : {}),
              ...(conditioningStretch ? { stretch: conditioningStretch } : {}),
            },
          }
        : {}),
      // #1899: the structure blocks the published draft was rendered with.
      ...(renderedStructure
        ? {
            structure: renderedStructure,
            structureVersion:
              typeof renderMetadataRecord.structureVersion === "string"
                ? renderMetadataRecord.structureVersion
                : REMIX_STRUCTURE_DSP_VERSION,
          }
        : {}),
      ...(conditioningStructure
        ? {
            conditioningStructure: {
              structure: conditioningStructure,
              structureVersion:
                typeof conditioningStructureRecord.structureVersion ===
                "string"
                  ? conditioningStructureRecord.structureVersion
                  : REMIX_STRUCTURE_DSP_VERSION,
            },
          }
        : {}),
      // #1902: the synthesized beat the published draft was rendered with —
      // an added part that is neither AI nor source audio.
      ...(renderedBeat
        ? {
            beat: renderedBeat,
            beatDspVersion:
              typeof renderMetadataRecord.beatDspVersion === "string"
                ? renderMetadataRecord.beatDspVersion
                : REMIX_BEAT_DSP_VERSION,
          }
        : {}),
      // #1901: the AI parts (generated takes) the published draft was
      // rendered with — provider, model, prompt and conform versions.
      ...(renderedParts.length > 0
        ? {
            parts: renderedParts,
            partsDspVersion:
              typeof renderMetadataRecord.partsDspVersion === "string"
                ? renderMetadataRecord.partsDspVersion
                : REMIX_PARTS_DSP_VERSION,
          }
        : {}),
      ...(addedParts.length > 0 ? { addedParts } : {}),
      ...(conditioningBeat
        ? {
            conditioningBeat: {
              beat: conditioningBeat,
              beatDspVersion:
                typeof conditioningBeatRecord.beatDspVersion === "string"
                  ? conditioningBeatRecord.beatDspVersion
                  : REMIX_BEAT_DSP_VERSION,
            },
          }
        : {}),
      ...(conditioningParts.length > 0
        ? {
            conditioningParts: {
              parts: conditioningParts,
              partsDspVersion:
                typeof conditioningPartsRecord.partsDspVersion === "string"
                  ? conditioningPartsRecord.partsDspVersion
                  : REMIX_PARTS_DSP_VERSION,
            },
          }
        : {}),
      ...(Array.isArray(metadata.generatedLayers)
        ? { generatedLayers: metadata.generatedLayers }
        : {}),
      ...(metadata.stemTransform && typeof metadata.stemTransform === "object"
        ? { stemTransform: metadata.stemTransform }
        : {}),
      synthIdPresent:
        typeof output.synthIdPresent === "boolean"
          ? output.synthIdPresent
          : null,
      seed: typeof output.seed === "number" ? output.seed : null,
      sampleRate:
        typeof output.sampleRate === "number" ? output.sampleRate : null,
      policyVersion: eligibility.policyVersion,
      publishedAt,
    };

    const rightsFields = {
      rightsRoute: "STANDARD_ESCROW",
      rightsFlags: [] as string[],
      rightsReason: REMIX_PUBLISH_RIGHTS_REASON,
      rightsPolicyVersion: UPLOAD_RIGHTS_POLICY_VERSION,
      rightsEvaluatedAt: new Date(),
    };

    const release = await prisma.$transaction(async (tx) => {
      // Conditional claim (#1167 standard): only the writer that flips
      // draft → published creates the release; a concurrent publish sees
      // zero rows and conflicts instead of creating a second release.
      const claimed = await tx.remixProject.updateMany({
        where: { id: project.id, status: "draft" },
        data: { status: "published", attribution },
      });
      if (claimed.count === 0) {
        throw new ConflictException({
          code: "already_published",
          message: "This remix project was already published.",
        });
      }

      const createdRelease = await tx.release.create({
        data: {
          artistId: artist.id,
          title: project.title,
          status: "ready",
          type: "remix",
          primaryArtist: artist.displayName,
          ...rightsFields,
          rightsSourceType: REMIX_PUBLISH_RIGHTS_SOURCE,
          tracks: {
            create: {
              title: project.title,
              artist: artist.displayName,
              processingStatus: "complete",
              generationMetadata: releaseTrackMetadata as Prisma.JsonObject,
              aiDisclosureLevel: aiDisclosure.level,
              aiContributionFacets: aiDisclosure.facets,
              aiDisclosureSource: "remix_derived",
              aiDisclosureVersion: AI_DISCLOSURE_VERSION,
              aiDeclaredAt: new Date(publishedAt),
              ...rightsFields,
              stems: {
                create: {
                  type: "master",
                  uri: storageResult.uri,
                  storageProvider: storageResult.provider,
                  // Local storage serves stem blobs from the DB row, like
                  // the AI-generation flow.
                  data:
                    storageResult.provider === "local"
                      ? toPrismaBytes(audioBytes)
                      : undefined,
                  mimeType,
                  // Pricing seed (#1413): so the master stem has a listing
                  // price the moment it becomes sellable. Deliberately omits
                  // every field so Prisma applies the StemPricing model's own
                  // defaults (schema.prisma) — the exact same numbers
                  // StemPricingService's "standard" template and its
                  // no-row-yet fallback already use for every other stem
                  // (backend/src/modules/pricing/stem-pricing.service.ts).
                  // No new price is introduced; see docs/rfc/business-model.md
                  // for canonical fee/price policy. Nested create on a
                  // brand-new stem id is inherently idempotent — no prior
                  // row can exist for it.
                  pricing: { create: {} },
                },
              },
            },
          },
        },
        include: { tracks: { select: { id: true } } },
      });

      await tx.remixProject.update({
        where: { id: project.id },
        data: { publishedReleaseId: createdRelease.id },
      });

      return createdRelease;
    });

    const trackId = release.tracks[0].id;

    this.eventBus.publish({
      eventName: "remix.published",
      eventVersion: 1,
      occurredAt: publishedAt,
      remixProjectId: project.id,
      creatorId: userId,
      sourceTrackId: project.sourceTrackId,
      // Cockpit attribution (#1121): the signal belongs to the artist
      // whose track was remixed.
      ...(sourceArtistId ? { artistId: sourceArtistId } : {}),
      releaseId: release.id,
      trackId,
      mode: project.mode,
      grounding,
      aiGenerated,
      creatorOwner: eligibility.creatorOwner,
      policyVersion: eligibility.policyVersion,
    });
    this.eventBus.publish({
      eventName: "catalog.ai_disclosure_recorded",
      eventVersion: 1,
      occurredAt: publishedAt,
      releaseId: release.id,
      trackId,
      level: aiDisclosure.level,
      source: "remix_derived",
      facets: aiDisclosure.facets,
    });

    const updated = (await loadProject(project.id))!;
    return {
      ...toRemixProjectResponse(
        updated,
        undefined,
        await projectEntitlements(this.entitlements, userId),
      ),
      publishedRelease: { releaseId: release.id, trackId },
    };
  }

  /**
   * Exports a completed draft's final render as a downloadable file (#1323).
   * Owner-only. Eligibility is re-checked server-side — the creation-time
   * decision is explicitly not trusted (consent flips, quarantines, and
   * license expiry must block export) — and `export` is enforced on top of
   * `allowed`, exactly as publish enforces `publish_resonate`. Export requires
   * a COMMERCIAL license on the source stems (the tier that grants
   * off-platform/monetized use). Only a completed draft can be exported, and
   * the render bytes are read through the shared draft-audio path.
   */
  async exportDraft(
    userId: string,
    projectId: string,
    variant: RemixExportVariant = "draft",
  ): Promise<RemixDraftExport | RemixStreamedExport> {
    const project = await loadOwnedProject(userId, projectId);

    const generationStatus = remixGenerationStatusFromMetadata(
      project.generationMetadata,
    );
    const outputUri = draftOutputUriFromMetadata(project.generationMetadata);
    if (generationStatus !== "completed" || !outputUri) {
      throw new ConflictException({
        code: "draft_not_completed",
        message:
          "Only a completed draft can be exported. Generate a draft and wait for it to finish first.",
        generationStatus: generationStatus ?? "none",
      });
    }

    const stemIds = project.stems.map((stem) => stem.stemId);
    const eligibility = await checkProjectEligibility(this.eligibilityService,
      userId,
      project,
      stemIds,
    );
    if (!eligibility.allowed) {
      publishDenialEvents(this.eventBus,
        { userId, sourceTrackId: project.sourceTrackId, stemIds },
        eligibility,
      );
      throw new ForbiddenException({
        message: "Exporting this remix is not allowed for its source",
        eligibility,
      });
    }
    if (!eligibility.allowedActions.includes("export")) {
      throw new ForbiddenException({
        code: "export_not_allowed",
        message:
          "Exporting this remix requires a commercial license on the source stems.",
        eligibility,
      });
    }
    // #2602: generated audio does not leave unmarked.
    assertDraftMarkedForRelease(project.generationMetadata);
    // #2980/#2981: projects with a kept Lyria 4 private pilot take stay private.
    await assertNoKeptLyria4PilotTake(project.id);

    // DJ extended (#2540, Pro): checked before any audio is read.
    let djPlan: ReturnType<typeof djExtendedPlan> | null = null;
    if (variant === "dj_extended") {
      const decision = await this.entitlements.pro(userId);
      if (!decision.allowed) {
        throw new ForbiddenException({
          code: "pro_required",
          message:
            "The DJ extended export is a Pro tool, which this account can't use right now.",
          fields: ["cues"],
          policyVersion: decision.policyVersion,
        });
      }
      djPlan = djExtendedPlan(
        parseDraftGrid(
          normalizeMetadataObject(project.generationMetadata).draftGrid,
        ),
        parseRemixCues(project.cues),
      );
      if ("unavailable" in djPlan) {
        throw new ConflictException({
          code: `dj_export_${djPlan.unavailable}`,
          message: DJ_EXPORT_UNAVAILABLE_MESSAGES[djPlan.unavailable],
        });
      }
    }

    // Stems (#2550, Pro): the draft must have been rendered with them.
    let stems: ReturnType<typeof parseRenderedStems> = null;
    if (variant === "stems") {
      const decision = await this.entitlements.pro(userId);
      if (!decision.allowed) {
        throw new ForbiddenException({
          code: "pro_required",
          message:
            "Exporting stems is a Pro tool, which this account can't use right now.",
          fields: ["renderStems"],
          policyVersion: decision.policyVersion,
        });
      }
      stems = parseRenderedStems(
        normalizeMetadataObject(project.generationMetadata).stems,
      );
      if (!stems) {
        throw new ConflictException({
          code: "stems_export_no_stems",
          message: STEMS_EXPORT_UNAVAILABLE_MESSAGES.no_stems,
        });
      }
    }

    const grounding =
      draftGroundingFromMetadata(project.generationMetadata) ?? "prompt_only";

    if (stems) {
      this.eventBus.publish({
        eventName: "remix.exported",
        eventVersion: 1,
        occurredAt: new Date().toISOString(),
        remixProjectId: project.id,
        creatorId: userId,
        sourceTrackId: project.sourceTrackId,
        mode: project.mode,
        grounding,
        aiGenerated: groundingAiGenerated(grounding),
        policyVersion: eligibility.policyVersion,
        variant: "stems",
      });
      const base = `${sanitizeDownloadFilename(project.title)}-Stems`;
      const manifest = stemsManifest({
        stems,
        title: project.title,
        draftGrid: parseDraftGrid(
          normalizeMetadataObject(project.generationMetadata).draftGrid,
        ),
        lineage: {
          remixProjectId: project.id,
          sourceTrackId: project.sourceTrackId,
          sourceReleaseId: project.sourceTrack.release.id ?? null,
          // Mashups (#2559): the second source, when there is one.
          ...(project.secondarySourceTrackId
            ? {
                secondarySourceTrackId: project.secondarySourceTrackId,
                secondarySourceReleaseId:
                  project.secondarySourceTrack?.release.id ?? null,
              }
            : {}),
          generationJobId: project.generationJobId,
          policyVersion: eligibility.policyVersion,
        },
      });
      const files = stems.files;
      const storage = this.storageProvider;
      const aiDisclosure = exportAiDisclosure(project.generationMetadata);
      return {
        streamed: true,
        mimeType: "application/zip",
        filename: `${base}.zip`,
        async writeTo(write) {
          const pending: Buffer[] = [];
          const zip = new StoredZipWriter((chunk) => pending.push(chunk));
          const flush = async () => {
            for (const chunk of pending.splice(0)) await write(chunk);
          };
          zip.add({
            name: "stems.json",
            // #2602: the AI disclosure travels in the manifest.
            data: Buffer.from(
              `${JSON.stringify({ ...manifest, ai: aiDisclosure }, null, 2)}\n`,
            ),
          });
          await flush();
          // One stem in memory at a time.
          for (const file of files) {
            const data = await storage.download(file.uri);
            if (!data) throw new Error(`Stem file ${file.name} is missing.`);
            zip.add({ name: file.name, data });
            await flush();
          }
          zip.finish();
          await flush();
        },
      };
    }

    const audio = await this.readCurrentDraftAudio(project);

    this.eventBus.publish({
      eventName: "remix.exported",
      eventVersion: 1,
      occurredAt: new Date().toISOString(),
      remixProjectId: project.id,
      creatorId: userId,
      sourceTrackId: project.sourceTrackId,
      mode: project.mode,
      grounding,
      aiGenerated: groundingAiGenerated(grounding),
      policyVersion: eligibility.policyVersion,
      ...(variant === "dj_extended" ? { variant } : {}),
    });

    if (djPlan && !("unavailable" in djPlan)) {
      const base = `${sanitizeDownloadFilename(project.title)}-DJ-Extended`;
      const audioFile = `${base}.mp3`;
      const extended = await renderDjExtended(
        audio.data,
        audioExtensionForMimeType(audio.mimeType),
        djPlan,
      );
      const sidecar = djCuesSidecar(
        djPlan,
        parseDraftGrid(
          normalizeMetadataObject(project.generationMetadata).draftGrid,
        )!,
        project.title,
        audioFile,
      );
      return {
        data: storeZip([
          { name: audioFile, data: extended },
          {
            name: `${base}.cues.json`,
            // #2602: the AI disclosure travels in the sidecar.
            data: Buffer.from(
              `${JSON.stringify(
                { ...sidecar, ai: exportAiDisclosure(project.generationMetadata) },
                null,
                2,
              )}\n`,
            ),
          },
        ]),
        mimeType: "application/zip",
        filename: `${base}.zip`,
      };
    }

    return {
      ...audio,
      filename: `${sanitizeDownloadFilename(project.title)}${audioExtensionForMimeType(
        audio.mimeType,
      )}`,
    };
  }

  /**
   * The catalog release needs an Artist row; remix creators without one get
   * a profile on first publish (same pattern as the AI-generation flow).
   */
  private async resolveCreatorArtist(userId: string) {
    const existing = await prisma.artist.findFirst({ where: { userId } });
    if (existing && existing.profileType !== CREATOR_PROFILE_TYPE) return existing;
    // A listener's creator profile (#3000) becomes a full one here: a published
    // remix can earn, so its owner needs the artist tools.
    const profile = { displayName: "Remix Creator", payoutAddress: userId };
    return prisma.artist.upsert({
      where: { userId },
      update: { ...profile, profileType: "manager" },
      create: { userId, ...profile },
    });
  }

  async getDraftAudio(
    userId: string,
    projectId: string,
    jobId?: string,
  ): Promise<RemixDraftAudio> {
    const project = await loadOwnedProject(userId, projectId);

    // Archived version playback (#1320): a jobId that is not the current
    // generation resolves through the owner's archived drafts only.
    if (jobId && jobId !== project.generationJobId) {
      const archived = previousDraftsFromMetadata(
        project.generationMetadata,
      ).find((entry) => entry.jobId === jobId);
      if (!archived) {
        throw new NotFoundException("Remix draft audio not found");
      }
      const data = await this.storageProvider.download(
        archived.output.outputUri,
      );
      if (!data) {
        throw new NotFoundException("Remix draft audio not found");
      }
      return {
        data,
        mimeType:
          archived.output.mimeType ??
          draftMimeTypeFromUri(archived.output.outputUri),
      };
    }

    return this.readCurrentDraftAudio(project);
  }

  /**
   * Reads the project's CURRENT draft render (bytes + mime) through the storage
   * provider. Shared by getDraftAudio (archived-version branch aside) and
   * exportDraft so the decrypt/read path is written once. 404s when no playable
   * draft output exists.
   */
  private async readCurrentDraftAudio(project: {
    generationMetadata: unknown;
  }): Promise<RemixDraftAudio> {
    const outputUri = draftOutputUriFromMetadata(project.generationMetadata);
    if (!outputUri) {
      throw new NotFoundException("Remix draft audio not found");
    }

    const data = await this.storageProvider.download(outputUri);
    if (!data) {
      throw new NotFoundException("Remix draft audio not found");
    }

    return {
      data,
      // Ground truth recorded at generation time; URI-derived detection is
      // the fallback for drafts stored before mimeType was recorded.
      mimeType:
        draftMimeTypeFromMetadata(project.generationMetadata) ??
        draftMimeTypeFromUri(outputUri),
    };
  }
}

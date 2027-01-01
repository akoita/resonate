/**
 * Shared effects recipe remix-fx/v4 (#1897, #1898, #1903) — Integration Test (Testcontainers)
 *
 * Against real Postgres: PATCH persists/normalizes/clears/keeps the recipe and
 * rejects invalid payloads with 400 before any write; reads return it; renders
 * receive it (with the bar-grid tempo) on the stem_mix and stem_plus_ai paths
 * while grounding stays unchanged. Renderers/providers are mocked at their
 * boundaries (the ffmpeg graph itself is covered by remix-fx-render.spec.ts).
 *
 * Run: npm run test:integration
 */

import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { prisma } from "../db/prisma";
import { EventBus } from "../modules/shared/event_bus";
import { RemixEligibilityService } from "../modules/remix/remix-eligibility.service";
import { RemixProjectService } from "../modules/remix/remix-project.service";
import { type RemixGenerationJobData } from "../modules/remix/remix-project.types";
import {
  REMIX_PRO_POLICY,
  RemixEntitlementsService,
  type RemixEntitlementDecision,
} from "../modules/remix/remix-entitlements";
import { stubGenerationCredits } from "./e2e-helpers";

/** A future paid policy that denies Pro (the seam's contract, #1903). */
class DenyingEntitlements extends RemixEntitlementsService {
  async pro(): Promise<RemixEntitlementDecision> {
    return {
      allowed: false,
      reason: "not_subscribed",
      policyVersion: "remix-pro-policy/test-deny",
    };
  }
}

const TEST_PREFIX = `remixfx_${Date.now()}_`;
const OWNER_ID = `${TEST_PREFIX}owner`;
const ARTIST_ID = `${TEST_PREFIX}artist`;
const TRACK_ID = `${TEST_PREFIX}track`;
const VOCALS_STEM_ID = `${TEST_PREFIX}stem_a_vocals`;
const DRUMS_STEM_ID = `${TEST_PREFIX}stem_b_drums`;

// 120 bpm, 64 s → a 4-section bar grid (8 bars = 16 s per section).
const BAR_FEATURES = {
  schemaVersion: "stem-audio-features/v1",
  tempoBpm: 120,
  tempoConfidence: 0.9,
  firstBeatSec: 0,
  durationSeconds: 64,
};

const storageProvider = {
  upload: jest.fn(),
  download: jest.fn(),
  downloadRange: jest.fn(),
  delete: jest.fn(),
};
const generationQueue = { add: jest.fn().mockResolvedValue({ id: "queued" }) };
const stemMixRenderer = {
  render: jest.fn().mockResolvedValue({
    provider: "stem-mix-render",
    jobId: "stem-mix-job",
    estimatedCostUsd: 0,
    outputMetadata: {
      outputUri: "local://stem-mix.mp3",
      mimeType: "audio/mpeg",
      synthIdPresent: false,
      seed: null,
      sampleRate: 48000,
    },
  }),
};
const layerProvider = {
  createRemixDraft: jest.fn().mockResolvedValue({
    provider: "lyria-3-pro-preview",
    jobId: "layer-job",
    estimatedCostUsd: 0.12,
    outputMetadata: {
      outputUri: "local://generated-layer.wav",
      mimeType: "audio/wav",
      synthIdPresent: true,
      seed: 909,
      sampleRate: 48000,
    },
  }),
};
const layeredRenderer = {
  render: jest.fn().mockResolvedValue({
    provider: "stem-plus-ai-layered-render",
    jobId: "layered-job",
    estimatedCostUsd: 0.12,
    outputMetadata: {
      outputUri: "local://stem-plus-ai.mp3",
      mimeType: "audio/mpeg",
      synthIdPresent: true,
      seed: 909,
      sampleRate: 48000,
    },
  }),
};

describe("Remix shared effects recipe (#1897, integration)", () => {
  let projectService: RemixProjectService;
  let eventBus: EventBus;
  let originalEnabled: string | undefined;
  let originalKind: string | undefined;

  beforeAll(async () => {
    originalEnabled = process.env.REMIX_GENERATION_ENABLED;
    originalKind = process.env.REMIX_GENERATION_PROVIDER_KIND;
    process.env.REMIX_GENERATION_ENABLED = "true";
    process.env.REMIX_GENERATION_PROVIDER_KIND = "lyria";

    await prisma.user.create({
      data: { id: OWNER_ID, email: `${TEST_PREFIX}owner@test.resonate` },
    });
    await prisma.artist.create({
      data: {
        id: ARTIST_ID,
        userId: OWNER_ID,
        displayName: "FX Artist",
        payoutAddress: `0x${"c3".repeat(20)}`,
      },
    });
    const release = await prisma.release.create({
      data: {
        id: `${TEST_PREFIX}release`,
        artistId: ARTIST_ID,
        title: "FX Release",
        status: "ready",
        rightsRoute: "STANDARD_ESCROW",
      },
    });
    await prisma.track.create({
      data: {
        id: TRACK_ID,
        releaseId: release.id,
        title: "FX Track",
        position: 1,
        contentStatus: "clean",
        rightsRoute: "STANDARD_ESCROW",
      },
    });
    await prisma.stem.createMany({
      data: [
        {
          id: VOCALS_STEM_ID,
          trackId: TRACK_ID,
          type: "vocals",
          uri: "local://v",
          audioFeatures: BAR_FEATURES,
        },
        {
          id: DRUMS_STEM_ID,
          trackId: TRACK_ID,
          type: "drums",
          uri: "local://d",
          audioFeatures: BAR_FEATURES,
        },
      ],
    });
  });

  afterAll(async () => {
    if (originalEnabled === undefined) delete process.env.REMIX_GENERATION_ENABLED;
    else process.env.REMIX_GENERATION_ENABLED = originalEnabled;
    if (originalKind === undefined) delete process.env.REMIX_GENERATION_PROVIDER_KIND;
    else process.env.REMIX_GENERATION_PROVIDER_KIND = originalKind;

    await prisma.remixProjectStem.deleteMany({
      where: { project: { sourceTrackId: TRACK_ID } },
    });
    await prisma.remixProject.deleteMany({ where: { sourceTrackId: TRACK_ID } });
    await prisma.stem.deleteMany({ where: { trackId: TRACK_ID } });
    await prisma.track.deleteMany({ where: { id: TRACK_ID } });
    await prisma.release.deleteMany({ where: { id: `${TEST_PREFIX}release` } });
    await prisma.artist.deleteMany({ where: { id: ARTIST_ID } });
    await prisma.user.deleteMany({ where: { id: OWNER_ID } });
    eventBus.destroy();
  });

  beforeEach(() => {
    if (!eventBus) eventBus = new EventBus();
    generationQueue.add.mockClear();
    stemMixRenderer.render.mockClear();
    layerProvider.createRemixDraft.mockClear();
    layeredRenderer.render.mockClear();
    projectService = new RemixProjectService(
      eventBus,
      new RemixEligibilityService(),
      layerProvider as never,
      stemMixRenderer as never,
      storageProvider as never,
      generationQueue as never,
      stubGenerationCredits() as never,
      layeredRenderer as never,
    );
  });

  async function createProject(
    title: string,
    mode: "stem_mix" | "variation" = "stem_mix",
  ) {
    return projectService.createProject({
      userId: OWNER_ID,
      sourceTrackId: TRACK_ID,
      stemIds: [VOCALS_STEM_ID, DRUMS_STEM_ID],
      title,
      mode,
      ...(mode === "variation" ? { prompt: "add a warm pad" } : {}),
    });
  }

  async function processQueued() {
    const queuedData = generationQueue.add.mock.calls.at(-1)?.[1] as
      RemixGenerationJobData;
    return projectService.processGenerationJob(queuedData);
  }

  async function storedEffects(projectId: string) {
    const row = await prisma.remixProject.findUniqueOrThrow({
      where: { id: projectId },
      select: { effects: true },
    });
    return row.effects;
  }

  it("PATCH persists, normalizes, returns, keeps, and clears effects", async () => {
    const created = await createProject("FX persist");
    expect(created.effects).toBeNull();

    const saved = await projectService.updateProject(OWNER_ID, created.id, {
      effects: {
        master: { speed: 0.854, space: 0.4549, tone: 0 },
        stems: {
          [VOCALS_STEM_ID]: { echo: 0.333 },
          [DRUMS_STEM_ID]: { space: 0 },
        },
      },
    });
    const normalized = {
      schemaVersion: "remix-fx/v4",
      master: { speed: 0.85, space: 0.45 },
      stems: { [VOCALS_STEM_ID]: { echo: 0.33 } },
    };
    expect(saved.effects).toEqual(normalized);
    expect(await storedEffects(created.id)).toEqual(normalized);

    // Reads return the stored recipe.
    const reopened = await projectService.getProject(OWNER_ID, created.id);
    expect(reopened.effects).toEqual(normalized);
    const listed = await projectService.listProjects(OWNER_ID);
    expect(listed.find((project) => project.id === created.id)?.effects).toEqual(
      normalized,
    );

    // Absent field = unchanged.
    const renamed = await projectService.updateProject(OWNER_ID, created.id, {
      title: "FX persist renamed",
    });
    expect(renamed.effects).toEqual(normalized);

    // Echoing the read shape back (with schemaVersion) is accepted.
    const echoed = await projectService.updateProject(OWNER_ID, created.id, {
      effects: normalized,
    });
    expect(echoed.effects).toEqual(normalized);

    // All-default recipe normalizes to null (untouched).
    const reset = await projectService.updateProject(OWNER_ID, created.id, {
      effects: { master: { speed: 1, space: 0 } },
    });
    expect(reset.effects).toBeNull();
    expect(await storedEffects(created.id)).toBeNull();

    // null clears.
    await projectService.updateProject(OWNER_ID, created.id, {
      effects: { master: { warmth: 0.5 } },
    });
    const cleared = await projectService.updateProject(OWNER_ID, created.id, {
      effects: null,
    });
    expect(cleared.effects).toBeNull();
    expect(await storedEffects(created.id)).toBeNull();
  });

  describe("Pro EQ and pan (#1903 S6a)", () => {
    function serviceWith(entitlements: RemixEntitlementsService) {
      return new RemixProjectService(
        eventBus,
        new RemixEligibilityService(),
        layerProvider as never,
        stemMixRenderer as never,
        storageProvider as never,
        generationQueue as never,
        stubGenerationCredits() as never,
        layeredRenderer as never,
        undefined,
        entitlements,
      );
    }
    const FREE = {
      allowed: true,
      reason: "free_for_everyone",
      policyVersion: REMIX_PRO_POLICY.version,
    };

    it("exposes the free-for-everyone entitlement on every project response", async () => {
      const created = await createProject("Pro DTO");
      expect(created.entitlements).toEqual({ pro: FREE });
      expect(
        (await projectService.getProject(OWNER_ID, created.id)).entitlements,
      ).toEqual({ pro: FREE });
      const listed = await projectService.listProjects(OWNER_ID);
      expect(
        listed.find((project) => project.id === created.id)?.entitlements,
      ).toEqual({ pro: FREE });
      const updated = await projectService.updateProject(OWNER_ID, created.id, {
        title: "Pro DTO renamed",
      });
      expect(updated.entitlements).toEqual({ pro: FREE });
    });

    it("PATCH persists Pro fields as v4 and renders them as stem audio", async () => {
      const created = await createProject("Pro persist");
      const saved = await projectService.updateProject(OWNER_ID, created.id, {
        effects: {
          schemaVersion: "remix-fx/v4",
          stems: {
            [VOCALS_STEM_ID]: { eqLow: 3.2, eqHigh: -1.5, pan: -0.304, punch: 0.456 },
            [DRUMS_STEM_ID]: { eqMid: 0, pan: 0, punch: 0 },
          },
        },
      });
      const normalized = {
        schemaVersion: "remix-fx/v4",
        stems: { [VOCALS_STEM_ID]: { eqLow: 3, eqHigh: -1.5, pan: -0.3, punch: 0.46 } },
      };
      expect(saved.effects).toEqual(normalized);
      expect(await storedEffects(created.id)).toEqual(normalized);

      await projectService.generateDraft(OWNER_ID, created.id, {});
      await processQueued();
      const renderInput = stemMixRenderer.render.mock.calls.at(-1)?.[0];
      expect(renderInput.fx).toEqual({ effects: normalized, bpm: 120 });
      // Pro effects are deterministic DSP, not AI.
      const completed = await projectService.getProject(OWNER_ID, created.id);
      expect(completed.generationMetadata).toEqual(
        expect.objectContaining({ status: "completed", grounding: "stem_audio" }),
      );
    });

    it("PATCH rejects out-of-range Pro values with 400", async () => {
      const created = await createProject("Pro invalid");
      for (const stemFx of [
        { eqLow: 13 },
        { eqMid: "2" },
        { pan: -1.5 },
        { punch: 1.5 },
        { punch: -0.2 },
      ]) {
        await expect(
          projectService.updateProject(OWNER_ID, created.id, {
            effects: { stems: { [VOCALS_STEM_ID]: stemFx } },
          }),
        ).rejects.toThrow(BadRequestException);
      }
      expect(await storedEffects(created.id)).toBeNull();
    });

    it("a denying policy refuses to SET Pro fields with 403 pro_required and writes nothing", async () => {
      const created = await createProject("Pro denied");
      const denied = serviceWith(new DenyingEntitlements());
      const attempt = denied.updateProject(OWNER_ID, created.id, {
        title: "should not persist",
        effects: { stems: { [VOCALS_STEM_ID]: { echo: 0.3, eqMid: 2, punch: 0.5 } } },
      });
      await expect(attempt).rejects.toThrow(ForbiddenException);
      await attempt.catch((error: ForbiddenException) => {
        expect(error.getStatus()).toBe(403);
        expect(error.getResponse()).toMatchObject({
          code: "pro_required",
          fields: [`stems.${VOCALS_STEM_ID}.eqMid`, `stems.${VOCALS_STEM_ID}.punch`],
          policyVersion: "remix-pro-policy/test-deny",
        });
      });
      const unchanged = await projectService.getProject(OWNER_ID, created.id);
      expect(unchanged.title).toBe("Pro denied");
      expect(unchanged.effects).toBeNull();
      // The DTO carries the denied decision, so the client hides Pro.
      expect((await denied.getProject(OWNER_ID, created.id)).entitlements).toEqual({
        pro: {
          allowed: false,
          reason: "not_subscribed",
          policyVersion: "remix-pro-policy/test-deny",
        },
      });
      // Non-Pro effects still save under the denying policy.
      const plain = await denied.updateProject(OWNER_ID, created.id, {
        effects: { stems: { [VOCALS_STEM_ID]: { echo: 0.3 } } },
      });
      expect(plain.effects).toEqual({
        schemaVersion: "remix-fx/v4",
        stems: { [VOCALS_STEM_ID]: { echo: 0.3 } },
      });
    });

    it("a denying policy never changes saved Pro fields: keeping and removing them still save", async () => {
      const created = await createProject("Pro saved");
      await projectService.updateProject(OWNER_ID, created.id, {
        effects: { stems: { [DRUMS_STEM_ID]: { eqLow: -6, pan: 0.5 } } },
      });
      const denied = serviceWith(new DenyingEntitlements());

      // Other edits that echo the saved Pro values back are accepted.
      const kept = await denied.updateProject(OWNER_ID, created.id, {
        effects: {
          master: { space: 0.2 },
          stems: { [DRUMS_STEM_ID]: { eqLow: -6, pan: 0.5, echo: 0.1 } },
        },
      });
      expect(kept.effects).toEqual({
        schemaVersion: "remix-fx/v4",
        master: { space: 0.2 },
        stems: { [DRUMS_STEM_ID]: { eqLow: -6, pan: 0.5, echo: 0.1 } },
      });
      // Changing one is a set.
      await expect(
        denied.updateProject(OWNER_ID, created.id, {
          effects: { stems: { [DRUMS_STEM_ID]: { eqLow: -5.5, pan: 0.5 } } },
        }),
      ).rejects.toThrow(ForbiddenException);
      // Removing them is always allowed.
      const removed = await denied.updateProject(OWNER_ID, created.id, {
        effects: { master: { space: 0.2 } },
      });
      expect(removed.effects).toEqual({
        schemaVersion: "remix-fx/v4",
        master: { space: 0.2 },
      });
    });

    describe("grid correction (#2539, S6c)", () => {
      const OVERRIDE = { schemaVersion: "remix-grid-override/v1", tempoBpm: 96, firstBeatSec: 0.5 };

      async function storedOverride(projectId: string) {
        const row = await prisma.remixProject.findUniqueOrThrow({
          where: { id: projectId },
          select: { gridOverride: true },
        });
        return row.gridOverride;
      }

      it("PATCH sets the override, serves the corrected grid beside the measured one, and resets", async () => {
        const created = await createProject("Grid correction");
        expect(created.sectionGrid).toMatchObject({ bpm: 120, overridden: false });

        const corrected = await projectService.updateProject(OWNER_ID, created.id, {
          gridOverride: { tempoBpm: 96.00049, firstBeatSec: 0.5 },
        });
        expect(corrected.sectionGrid).toMatchObject({
          kind: "bars",
          bpm: 96,
          firstBeatSec: 0.5,
          overridden: true,
          sectionSeconds: 20,
          measured: { bpm: 120, firstBeatSec: 0 },
        });
        expect(await storedOverride(created.id)).toEqual(OVERRIDE);
        // The stems' measured analysis is untouched.
        const stem = await prisma.stem.findUniqueOrThrow({ where: { id: VOCALS_STEM_ID } });
        expect(stem.audioFeatures).toEqual(BAR_FEATURES);
        // Reads serve the same corrected grid.
        expect((await projectService.getProject(OWNER_ID, created.id)).sectionGrid).toMatchObject({ bpm: 96 });

        const reset = await projectService.updateProject(OWNER_ID, created.id, { gridOverride: null });
        expect(reset.sectionGrid).toMatchObject({ bpm: 120, overridden: false });
        expect(await storedOverride(created.id)).toBeNull();
      });

      it("PATCH rejects an invalid override with 400 and writes nothing", async () => {
        const created = await createProject("Grid invalid");
        await expect(
          projectService.updateProject(OWNER_ID, created.id, {
            title: "nope",
            gridOverride: { tempoBpm: 500, firstBeatSec: 0 },
          }),
        ).rejects.toThrow(BadRequestException);
        expect(await storedOverride(created.id)).toBeNull();
        expect((await projectService.getProject(OWNER_ID, created.id)).title).toBe("Grid invalid");
      });

      it("a denying policy refuses to set a correction but always allows resetting it", async () => {
        const created = await createProject("Grid denied");
        await projectService.updateProject(OWNER_ID, created.id, { gridOverride: OVERRIDE });
        const denied = serviceWith(new DenyingEntitlements());
        const attempt = denied.updateProject(OWNER_ID, created.id, {
          gridOverride: { tempoBpm: 100, firstBeatSec: 0 },
        });
        await expect(attempt).rejects.toThrow(ForbiddenException);
        await attempt.catch((error: ForbiddenException) => {
          expect(error.getResponse()).toMatchObject({ code: "pro_required", fields: ["gridOverride"] });
        });
        expect(await storedOverride(created.id)).toEqual(OVERRIDE);
        // Re-sending the saved value is not a new Pro edit.
        await denied.updateProject(OWNER_ID, created.id, { gridOverride: OVERRIDE });
        await denied.updateProject(OWNER_ID, created.id, { gridOverride: null });
        expect(await storedOverride(created.id)).toBeNull();
      });

      it("validates a beat in the same PATCH against the corrected grid", async () => {
        const created = await createProject("Grid and beat");
        // 64 s at 96 BPM = 20 s sections anchored at 0.5 s: 3 sections (the
        // measured 120 BPM grid has 4), so 3 beat blocks are valid.
        const updated = await projectService.updateProject(OWNER_ID, created.id, {
          gridOverride: OVERRIDE,
          beat: {
            schemaVersion: "remix-beat/v1",
            kit: "808",
            pattern: { kick: Array.from({ length: 16 }, (_, i) => i % 4 === 0) },
            swing: 0,
            gainDb: 0,
            blocks: [true, false, true],
          },
        });
        expect(updated.sectionGrid?.sections).toHaveLength(3);
        expect(updated.beat?.blocks).toEqual([true, false, true]);
      });
    });

    describe("cue and loop points (#2540, S6d)", () => {
      const CUES = {
        schemaVersion: "remix-cues/v1",
        intro: { startBar: 0, bars: 4, repeats: 2 },
        outro: null,
      };

      it("PATCH sets, serves and clears cues; no draft means no DJ export yet", async () => {
        const created = await createProject("Cues");
        expect(created.cues).toBeNull();
        expect(created.djExport).toEqual({ available: false, reason: "no_draft" });
        const updated = await projectService.updateProject(OWNER_ID, created.id, {
          cues: { intro: { startBar: 0, bars: 4, repeats: 2 } },
        });
        expect(updated.cues).toEqual(CUES);
        expect((await projectService.getProject(OWNER_ID, created.id)).cues).toEqual(CUES);
        const cleared = await projectService.updateProject(OWNER_ID, created.id, { cues: null });
        expect(cleared.cues).toBeNull();
      });

      it("PATCH rejects invalid cues with 400 and writes nothing", async () => {
        const created = await createProject("Cues invalid");
        await expect(
          projectService.updateProject(OWNER_ID, created.id, {
            title: "nope",
            cues: { intro: { startBar: 0, bars: 3, repeats: 1 } },
          }),
        ).rejects.toThrow(BadRequestException);
        expect((await projectService.getProject(OWNER_ID, created.id)).title).toBe("Cues invalid");
      });

      it("a denying policy refuses to set cues but always allows clearing them", async () => {
        const created = await createProject("Cues denied");
        await projectService.updateProject(OWNER_ID, created.id, { cues: CUES });
        const denied = serviceWith(new DenyingEntitlements());
        const attempt = denied.updateProject(OWNER_ID, created.id, {
          cues: { intro: { startBar: 1, bars: 4, repeats: 2 } },
        });
        await expect(attempt).rejects.toThrow(ForbiddenException);
        await attempt.catch((error: ForbiddenException) => {
          expect(error.getResponse()).toMatchObject({ code: "pro_required", fields: ["cues"] });
        });
        // Re-sending the saved cues is not a change, and clearing is always allowed.
        await expect(denied.updateProject(OWNER_ID, created.id, { cues: CUES })).resolves.toBeDefined();
        const cleared = await denied.updateProject(OWNER_ID, created.id, { cues: null });
        expect(cleared.cues).toBeNull();
      });
    });

    describe("automation lanes (#2541, S6e)", () => {
      const LANES = {
        schemaVersion: "remix-automation/v1",
        stems: {
          [VOCALS_STEM_ID]: {
            level: [
              { bar: 0, value: -12 },
              { bar: 4, value: 0 },
            ],
            filter: [{ bar: 2, value: -0.5 }],
          },
        },
      };

      it("PATCH sets, serves and clears automation", async () => {
        const created = await createProject("Automation");
        expect(created.automation).toBeNull();
        const updated = await projectService.updateProject(OWNER_ID, created.id, {
          automation: { stems: LANES.stems },
        });
        expect(updated.automation).toEqual(LANES);
        expect((await projectService.getProject(OWNER_ID, created.id)).automation).toEqual(LANES);
        const cleared = await projectService.updateProject(OWNER_ID, created.id, { automation: null });
        expect(cleared.automation).toBeNull();
      });

      it("PATCH rejects invalid automation with 400 and writes nothing", async () => {
        const created = await createProject("Automation invalid");
        for (const automation of [
          { stems: { "not-a-project-stem": { level: [{ bar: 0, value: 0 }] } } },
          { stems: { [VOCALS_STEM_ID]: { level: [{ bar: 0, value: 12 }] } } },
          { stems: { [VOCALS_STEM_ID]: { filter: [{ bar: 1.5, value: 0 }] } } },
        ]) {
          await expect(
            projectService.updateProject(OWNER_ID, created.id, { title: "nope", automation }),
          ).rejects.toThrow(BadRequestException);
        }
        expect((await projectService.getProject(OWNER_ID, created.id)).title).toBe("Automation invalid");
      });

      it("a denying policy refuses to set automation but always allows clearing it", async () => {
        const created = await createProject("Automation denied");
        await projectService.updateProject(OWNER_ID, created.id, { automation: LANES });
        const denied = serviceWith(new DenyingEntitlements());
        const attempt = denied.updateProject(OWNER_ID, created.id, {
          automation: { stems: { [VOCALS_STEM_ID]: { level: [{ bar: 0, value: -3 }] } } },
        });
        await expect(attempt).rejects.toThrow(ForbiddenException);
        await attempt.catch((error: ForbiddenException) => {
          expect(error.getResponse()).toMatchObject({ code: "pro_required", fields: ["automation"] });
        });
        await expect(denied.updateProject(OWNER_ID, created.id, { automation: LANES })).resolves.toBeDefined();
        const cleared = await denied.updateProject(OWNER_ID, created.id, { automation: null });
        expect(cleared.automation).toBeNull();
      });
    });
  });

  it("PATCH rejects invalid effects with 400 and writes nothing", async () => {
    const created = await createProject("FX invalid");
    await projectService.updateProject(OWNER_ID, created.id, {
      effects: { master: { space: 0.2 } },
    });

    const invalid: unknown[] = [
      "slowed",
      { master: { speed: 2 } },
      { master: { space: "0.5" } },
      { master: { pitch: 1 } },
      { stems: { "not-a-project-stem": { echo: 0.5 } } },
      { stems: { [VOCALS_STEM_ID]: { echo: -0.1 } } },
      { schemaVersion: "remix-fx/v5" },
      { master: { semitones: 1.5 } },
      { master: { semitones: 7 } },
      { master: { keepPitch: "yes" } },
    ];
    for (const effects of invalid) {
      await expect(
        projectService.updateProject(OWNER_ID, created.id, {
          title: "should not persist",
          effects,
        }),
      ).rejects.toThrow(BadRequestException);
    }

    const unchanged = await projectService.getProject(OWNER_ID, created.id);
    expect(unchanged.title).toBe("FX invalid");
    expect(unchanged.effects).toEqual({
      schemaVersion: "remix-fx/v4",
      master: { space: 0.2 },
    });
  });

  it("PATCH accepts the v2 tempo/key fields, reads them back, and upgrades stored v1 (#1898)", async () => {
    const created = await createProject("FX v2 pitch");
    const saved = await projectService.updateProject(OWNER_ID, created.id, {
      effects: {
        schemaVersion: "remix-fx/v1",
        master: { speed: 0.85, keepPitch: true, semitones: -2 },
      },
    });
    const normalized = {
      schemaVersion: "remix-fx/v4",
      master: { speed: 0.85, keepPitch: true, semitones: -2 },
    };
    expect(saved.effects).toEqual(normalized);
    expect(await storedEffects(created.id)).toEqual(normalized);
    expect((await projectService.getProject(OWNER_ID, created.id)).effects).toEqual(
      normalized,
    );

    // keepPitch false and semitones 0 are omitted.
    const plain = await projectService.updateProject(OWNER_ID, created.id, {
      effects: { master: { speed: 0.85, keepPitch: false, semitones: 0 } },
    });
    expect(plain.effects).toEqual({
      schemaVersion: "remix-fx/v4",
      master: { speed: 0.85 },
    });

    // A stored v1 row (written before #1898) reads as v3 with the same values.
    await prisma.remixProject.update({
      where: { id: created.id },
      data: { effects: { schemaVersion: "remix-fx/v1", master: { speed: 1.1 } } },
    });
    expect((await projectService.getProject(OWNER_ID, created.id)).effects).toEqual({
      schemaVersion: "remix-fx/v4",
      master: { speed: 1.1 },
    });
  });

  it("stem_mix renders receive the v2 tempo/key recipe unchanged (#1898)", async () => {
    const created = await createProject("FX v2 render");
    await projectService.updateProject(OWNER_ID, created.id, {
      effects: { master: { speed: 1.2, keepPitch: true, semitones: 3 } },
    });
    await projectService.generateDraft(OWNER_ID, created.id, {});
    await processQueued();
    const renderInput = stemMixRenderer.render.mock.calls.at(-1)?.[0];
    expect(renderInput.fx).toEqual({
      effects: {
        schemaVersion: "remix-fx/v4",
        master: { speed: 1.2, keepPitch: true, semitones: 3 },
      },
      bpm: 120,
    });
    // Tempo/key are DSP, not AI: grounding stays stem_audio.
    const completed = await projectService.getProject(OWNER_ID, created.id);
    expect(completed.generationMetadata).toEqual(
      expect.objectContaining({ status: "completed", grounding: "stem_audio" }),
    );
  });

  it("reads a malformed stored recipe as null", async () => {
    const created = await createProject("FX malformed");
    await prisma.remixProject.update({
      where: { id: created.id },
      data: { effects: { schemaVersion: "remix-fx/v1", master: { speed: 7 } } },
    });
    const read = await projectService.getProject(OWNER_ID, created.id);
    expect(read.effects).toBeNull();
  });

  it("stem_mix renders receive the recipe and the bar-grid tempo", async () => {
    const created = await createProject("FX stem mix");
    await projectService.updateProject(OWNER_ID, created.id, {
      effects: {
        master: { speed: 0.85, space: 0.3 },
        stems: { [DRUMS_STEM_ID]: { echo: 0.5 } },
      },
    });
    await projectService.generateDraft(OWNER_ID, created.id, {});
    await processQueued();

    const renderInput = stemMixRenderer.render.mock.calls.at(-1)?.[0];
    expect(renderInput.fx).toEqual({
      effects: {
        schemaVersion: "remix-fx/v4",
        master: { speed: 0.85, space: 0.3 },
        stems: { [DRUMS_STEM_ID]: { echo: 0.5 } },
      },
      bpm: 120,
    });

    // Effects are DSP, not AI: grounding stays stem_audio.
    const completed = await projectService.getProject(OWNER_ID, created.id);
    expect(completed.generationMetadata).toEqual(
      expect.objectContaining({
        status: "completed",
        grounding: "stem_audio",
      }),
    );
  });

  it("stem_mix renders without effects carry no fx at all", async () => {
    const created = await createProject("FX none");
    await projectService.generateDraft(OWNER_ID, created.id, {});
    await processQueued();
    const renderInput = stemMixRenderer.render.mock.calls.at(-1)?.[0];
    expect("fx" in renderInput).toBe(false);
  });

  it("time-grid projects render effects without a bpm", async () => {
    const created = await createProject("FX time grid");
    await prisma.stem.updateMany({
      where: { trackId: TRACK_ID },
      data: {
        audioFeatures: {
          schemaVersion: "stem-audio-features/v1",
          durationSeconds: 64,
        },
      },
    });
    try {
      await projectService.updateProject(OWNER_ID, created.id, {
        effects: { stems: { [VOCALS_STEM_ID]: { echo: 0.4 } } },
      });
      await projectService.generateDraft(OWNER_ID, created.id, {});
      await processQueued();
      const renderInput = stemMixRenderer.render.mock.calls.at(-1)?.[0];
      expect(renderInput.fx).toEqual({
        effects: {
          schemaVersion: "remix-fx/v4",
          stems: { [VOCALS_STEM_ID]: { echo: 0.4 } },
        },
        bpm: null,
      });
    } finally {
      await prisma.stem.updateMany({
        where: { trackId: TRACK_ID },
        data: { audioFeatures: BAR_FEATURES },
      });
    }
  });

  it("audio-conditioned drafts record the conditioning effects (#1897)", async () => {
    process.env.REMIX_GENERATION_PROVIDER_KIND = "audio-conditioned";
    try {
      const created = await createProject("FX conditioned", "variation");
      await projectService.updateProject(OWNER_ID, created.id, {
        effects: { master: { speed: 0.9, space: 0.2 } },
      });
      // Provider mocked at its boundary; it echoes the recipe it conditioned
      // on, exactly like AudioConditionedRemixGenerationProvider does.
      layerProvider.createRemixDraft.mockImplementationOnce(
        async (input: { renderFx?: { effects: unknown } }) => ({
          provider: "stable-audio-3-medium",
          jobId: "conditioned-job",
          estimatedCostUsd: 0.05,
          outputMetadata: {
            outputUri: "local://conditioned.wav",
            mimeType: "audio/wav",
            synthIdPresent: false,
            seed: 1,
            sampleRate: 44100,
          },
          ...(input.renderFx
            ? {
                conditioningEffects: {
                  effects: input.renderFx.effects,
                  effectsDspVersion: "remix-fx-dsp/v1",
                },
              }
            : {}),
        }),
      );
      await projectService.generateDraft(OWNER_ID, created.id, {});
      await processQueued();

      const providerInput = layerProvider.createRemixDraft.mock.calls.at(-1)?.[0];
      expect(providerInput.renderFx).toEqual({
        effects: { schemaVersion: "remix-fx/v4", master: { speed: 0.9, space: 0.2 } },
        bpm: 120,
      });
      // Not lyria: no layered render, the provider audio is the draft.
      expect(layeredRenderer.render).not.toHaveBeenCalled();

      const completed = await projectService.getProject(OWNER_ID, created.id);
      const metadata = completed.generationMetadata as Record<string, unknown>;
      expect(metadata.status).toBe("completed");
      expect(metadata.conditioningEffects).toEqual({
        effects: { schemaVersion: "remix-fx/v4", master: { speed: 0.9, space: 0.2 } },
        effectsDspVersion: "remix-fx-dsp/v1",
      });
      expect("renderMetadata" in metadata).toBe(false);
    } finally {
      process.env.REMIX_GENERATION_PROVIDER_KIND = "lyria";
    }
  });

  it("stem_plus_ai passes the recipe to the provider and the layered render", async () => {
    const created = await createProject("FX layered", "variation");
    await projectService.updateProject(OWNER_ID, created.id, {
      effects: { master: { speed: 1.1, warmth: 0.25 } },
    });
    await projectService.generateDraft(OWNER_ID, created.id, {});
    await processQueued();

    const expectedFx = {
      effects: {
        schemaVersion: "remix-fx/v4",
        master: { speed: 1.1, warmth: 0.25 },
      },
      bpm: 120,
    };
    const providerInput = layerProvider.createRemixDraft.mock.calls.at(-1)?.[0];
    expect(providerInput.renderFx).toEqual(expectedFx);
    const renderInput = layeredRenderer.render.mock.calls.at(-1)?.[0];
    expect(renderInput.fx).toEqual(expectedFx);
  });
});

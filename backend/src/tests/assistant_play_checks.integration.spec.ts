/**
 * #2812 (ADR-TE-9.4): an assistant-started play counts toward payout totals
 * only after its check passed, and the AI DJ quality dashboard reports
 * assistant use as counts. Plays are server-side play records (#3012).
 */
import { prisma } from "../db/prisma";
import { recordAssistantPlayCheck } from "../modules/sessions/playback_intents.service";
import { PlayPayoutTotalsService } from "../modules/analytics/play_payout_totals";
import { AssistantQualitySource } from "../modules/analytics/analytics_assistants";

const TEST_PREFIX = `aplaychk_${Date.now()}_`;
const USER_ID = `${TEST_PREFIX}user`;
const ARTIST_ID = `${TEST_PREFIX}artist`;
const COMMAND_PASSED = `${TEST_PREFIX}cmd_passed`;
const COMMAND_PENDING = `${TEST_PREFIX}cmd_pending`;
const COMMAND_DECLINED = `${TEST_PREFIX}cmd_declined`;
const eventIds: string[] = [];

/** A counted server-side play record (#3012). */
async function completedPlay(payload: { initiator?: string; playbackCommandId?: string }, finishedAt: Date) {
  const token = `${TEST_PREFIX}tok_${eventIds.length}`;
  eventIds.push(token);
  await prisma.playRecord.create({
    data: {
      token,
      listenerUserId: USER_ID,
      trackId: `${TEST_PREFIX}track`,
      releaseId: `${TEST_PREFIX}release`,
      artistId: ARTIST_ID,
      issuedAt: new Date(finishedAt.getTime() - 60_000),
      finishedAt,
      requiredSeconds: 30,
      counted: true,
      initiator: payload.initiator ?? null,
      playbackCommandId: payload.playbackCommandId ?? null,
    },
  });
}

describe("assistant play checks (#2812)", () => {
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const at = new Date(Date.now() - 30 * 60 * 1000);

  beforeAll(async () => {
    await prisma.user.create({ data: { id: USER_ID, email: `${TEST_PREFIX}@test.resonate` } });
    for (const commandId of [COMMAND_PASSED, COMMAND_PENDING, COMMAND_DECLINED]) {
      await prisma.assistantPlayCheck.create({
        data: { commandId, userId: USER_ID, clientId: `${TEST_PREFIX}client`, trackCount: 1 },
      });
    }
    // Two plays the listener started, one per assistant command, and one
    // assistant play with no check at all.
    await completedPlay({ initiator: "listener" }, at);
    await completedPlay({}, at);
    await completedPlay({ initiator: "external_agent", playbackCommandId: COMMAND_PASSED }, at);
    await completedPlay({ initiator: "external_agent", playbackCommandId: COMMAND_PENDING }, at);
    await completedPlay({ initiator: "external_agent", playbackCommandId: COMMAND_DECLINED }, at);
    await completedPlay({ initiator: "external_agent", playbackCommandId: `${TEST_PREFIX}unknown` }, at);
  });

  afterAll(async () => {
    await prisma.playRecord.deleteMany({ where: { token: { in: eventIds } } });
    await prisma.assistantPlayCheck.deleteMany({ where: { userId: USER_ID } });
    await prisma.user.deleteMany({ where: { id: USER_ID } });
  });

  it("holds an assistant play out of payout totals until its check passes", async () => {
    const totals = new PlayPayoutTotalsService();
    const before = await totals.totals({ since, artistId: ARTIST_ID });
    expect(before).toEqual({ countable: 2, heldAssistantPlays: 4, checkedAssistantPlays: 0 });

    await recordAssistantPlayCheck(COMMAND_PASSED, USER_ID, "playing");
    await recordAssistantPlayCheck(COMMAND_DECLINED, USER_ID, "blocked_by_policy");
    // A check is recorded once: a later outcome does not flip it.
    await recordAssistantPlayCheck(COMMAND_DECLINED, USER_ID, "playing");
    // Another listener cannot settle this listener's check.
    await recordAssistantPlayCheck(COMMAND_PENDING, `${TEST_PREFIX}someone_else`, "playing");

    const after = await totals.totals({ since, artistId: ARTIST_ID });
    expect(after).toEqual({ countable: 3, heldAssistantPlays: 3, checkedAssistantPlays: 1 });

    const rows = await prisma.assistantPlayCheck.findMany({ where: { userId: USER_ID }, orderBy: { commandId: "asc" } });
    expect(rows.map((row) => [row.commandId, row.status, row.reason])).toEqual([
      [COMMAND_DECLINED, "failed", "listener_blocked_by_policy"],
      [COMMAND_PASSED, "passed", "listener_confirmed_on_device"],
      [COMMAND_PENDING, "pending", null],
    ]);
  });

  it("reports assistant use as counts on the quality dashboard", async () => {
    const report = await new AssistantQualitySource(new PlayPayoutTotalsService()).report(1);
    expect(report.status).toBe("ok");
    expect(report.plays.requested).toBeGreaterThanOrEqual(3);
    expect(report.plays.passed).toBeGreaterThanOrEqual(1);
    expect(report.payout.heldAssistantPlays).toBeGreaterThanOrEqual(3);
    // Counts only: nothing in the report names this listener or command.
    expect(JSON.stringify(report)).not.toContain(TEST_PREFIX);
  });
});

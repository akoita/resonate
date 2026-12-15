-- #2980: keep/discard/undecided state for private Lyria 4 accompaniment takes.
ALTER TABLE "LyriaPilotAccompanimentJob"
  ADD COLUMN "decisionState" VARCHAR(24) NOT NULL DEFAULT 'undecided',
  ADD COLUMN "decidedAt" TIMESTAMP(3);

CREATE INDEX "LyriaPilotAccompanimentJob_remixProjectId_decisionState_idx"
  ON "LyriaPilotAccompanimentJob"("remixProjectId", "decisionState");

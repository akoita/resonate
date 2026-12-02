-- #2826: "Agents and my music". The defaults apply to every existing artist:
-- focus sessions allowed, licensing by creator agents only on request, no AI
-- use or training.
ALTER TABLE "Artist" ADD COLUMN "assistantFocusUse" VARCHAR(16) NOT NULL DEFAULT 'allowed';
ALTER TABLE "Artist" ADD COLUMN "agentLicensing" VARCHAR(16) NOT NULL DEFAULT 'ask';
ALTER TABLE "Artist" ADD COLUMN "agentAiUse" VARCHAR(16) NOT NULL DEFAULT 'never';

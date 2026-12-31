-- The agent wallet and its session keys were removed: no code creates, reads,
-- rotates or revokes a row of "SessionKey" any more. Each row held a wrapped
-- agent key, so the rows are deleted rather than left behind with nothing able
-- to revoke them. The table and its columns stay; a later migration drops them.
-- A deleted key cannot be used, which also ends whatever on-chain permission a
-- person had granted to it.
DELETE FROM "SessionKey";

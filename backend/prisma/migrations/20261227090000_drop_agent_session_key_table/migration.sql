-- The agent wallet and its session keys were removed, and migration
-- 20261226100000_delete_agent_session_keys emptied this table. Nothing reads
-- or writes it, so it goes. The check below refuses to drop a table that still
-- holds a row, instead of deleting data silently.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "SessionKey") THEN
    RAISE EXCEPTION 'SessionKey still holds rows; run 20261226100000_delete_agent_session_keys first';
  END IF;
END $$;

DROP TABLE "SessionKey";

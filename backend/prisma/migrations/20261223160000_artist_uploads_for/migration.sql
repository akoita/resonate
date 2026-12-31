-- Whose music the account uploads: "own" or "managed". Existing profiles stay unanswered (null).
ALTER TABLE "Artist" ADD COLUMN "uploadsFor" VARCHAR(16);

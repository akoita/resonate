-- #3034: "Tell us" feedback lands in the support queue as its own kind.
-- Every existing row is a contact-support request.
ALTER TABLE "SupportRequest" ADD COLUMN "kind" VARCHAR(16) NOT NULL DEFAULT 'request';
ALTER TABLE "SupportRequest" ADD COLUMN "feeling" VARCHAR(16);
ALTER TABLE "SupportRequest" ADD COLUMN "page" VARCHAR(200);
ALTER TABLE "SupportRequest" ADD COLUMN "appVersion" VARCHAR(64);
ALTER TABLE "SupportRequest" ADD COLUMN "moment" VARCHAR(32);
ALTER TABLE "SupportRequest" ADD COLUMN "screenshotUri" TEXT;
ALTER TABLE "SupportRequest" ADD COLUMN "screenshotMimeType" VARCHAR(32);
CREATE INDEX "SupportRequest_kind_page_createdAt_idx" ON "SupportRequest"("kind", "page", "createdAt");

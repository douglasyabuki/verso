ALTER TABLE "account_operation"
    ADD COLUMN "authorizedWorkspaceId" TEXT,
    ADD COLUMN "authorizedResumeId" TEXT,
    ADD COLUMN "authorizedFingerprint" TEXT,
    ADD COLUMN "automaticOutcome" TEXT,
    ADD COLUMN "automaticUploadId" TEXT,
    ADD COLUMN "automaticRequestHash" TEXT,
    ADD COLUMN "automaticLinkId" TEXT,
    ADD COLUMN "automaticReleaseId" TEXT;

-- Outcome identities survive publication rollback, revocation, and release deletion.
CREATE UNIQUE INDEX "account_operation_userId_automaticUploadId_key"
    ON "account_operation"("userId", "automaticUploadId");

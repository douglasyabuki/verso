ALTER TABLE "account_workspace"
  ADD COLUMN "collectionId" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  ADD COLUMN "resumeStarts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "account_previous_workspace"
  ADD COLUMN "collectionId" TEXT NOT NULL DEFAULT gen_random_uuid()::text;

CREATE TABLE "resume_version" (
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "collectionId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "generation" INTEGER NOT NULL,
  "revision" INTEGER NOT NULL,
  "resumeId" TEXT NOT NULL,
  "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rendererId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "snapshotSha256" TEXT NOT NULL,
  "pdfSha256" TEXT NOT NULL,
  "snapshotBytes" INTEGER NOT NULL,
  "pdfBytes" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  PRIMARY KEY ("userId", "collectionId", "versionId")
);

CREATE TABLE "version_pdf" (
  "userId" TEXT NOT NULL,
  "collectionId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "pdf" BYTEA NOT NULL,
  PRIMARY KEY ("userId", "collectionId", "versionId"),
  FOREIGN KEY ("userId", "collectionId", "versionId")
    REFERENCES "resume_version"("userId", "collectionId", "versionId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "version_receipt" (
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "operationId" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "collectionId" TEXT NOT NULL,
  "retired" BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY ("userId", "operationId")
);

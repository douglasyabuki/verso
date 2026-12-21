-- Public URLs for stored version PDFs. Additive: deploy with its readers before
-- the legacy release cutover.
CREATE TABLE "version_share" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "token" TEXT NOT NULL,
  "collectionId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("userId", "collectionId", "versionId")
    REFERENCES "resume_version"("userId", "collectionId", "versionId") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "version_share_token_key" ON "version_share"("token");
CREATE UNIQUE INDEX "version_share_userId_collectionId_versionId_key"
  ON "version_share"("userId", "collectionId", "versionId");
CREATE UNIQUE INDEX "version_share_userId_operationId_key"
  ON "version_share"("userId", "operationId");

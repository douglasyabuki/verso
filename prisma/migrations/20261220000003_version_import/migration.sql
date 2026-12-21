-- One staged Backup with versions or guest import per account. Its version rows
-- use the staged collection ID until a reviewed replacement adopts them.
CREATE TABLE "version_import" (
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "collectionId" TEXT NOT NULL,
  "manifest" JSONB NOT NULL,
  "manifestHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId")
);

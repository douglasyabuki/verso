-- Collection that owns each published PDF. Releases from generations that no
-- longer have a recorded collection stay unverified.
ALTER TABLE "public_release" ADD COLUMN "collectionId" TEXT;
UPDATE "public_release" r SET "collectionId" = w."collectionId"
  FROM "account_workspace" w
  WHERE w."userId" = r."userId" AND w."workspaceId" = r."workspaceId"
    AND w."generation" = r."generation";
UPDATE "public_release" r SET "collectionId" = p."collectionId"
  FROM "account_previous_workspace" p
  WHERE r."collectionId" IS NULL AND p."userId" = r."userId"
    AND p."workspaceId" = r."workspaceId" AND p."generation" = r."generation";

CREATE TABLE "resume_deletion" (
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "deletionId" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "collectionId" TEXT NOT NULL,
  "generation" INTEGER NOT NULL,
  "scope" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "bytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId", "deletionId")
);

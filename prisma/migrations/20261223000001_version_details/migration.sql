-- Private titles and notes for stored versions. Existing versions have no
-- details row and show a date-based fallback title. Rows follow their version
-- through resume deletion and Undo, and are removed with it.
CREATE TABLE "version_detail" (
  "userId" TEXT NOT NULL,
  "collectionId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "title" TEXT,
  "titleRevision" INTEGER NOT NULL,
  "bytes" INTEGER NOT NULL,
  PRIMARY KEY ("userId", "collectionId", "versionId"),
  FOREIGN KEY ("userId", "collectionId", "versionId")
    REFERENCES "resume_version"("userId", "collectionId", "versionId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "version_note" (
  "userId" TEXT NOT NULL,
  "collectionId" TEXT NOT NULL,
  "versionId" TEXT NOT NULL,
  "noteId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "organization" TEXT,
  "role" TEXT,
  "usedOn" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "revision" INTEGER NOT NULL,
  PRIMARY KEY ("userId", "collectionId", "versionId", "noteId"),
  FOREIGN KEY ("userId", "collectionId", "versionId")
    REFERENCES "resume_version"("userId", "collectionId", "versionId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Set only on receipts of title and note changes, which may be pruned.
ALTER TABLE "version_receipt" ADD COLUMN "expiresAt" TIMESTAMP(3);

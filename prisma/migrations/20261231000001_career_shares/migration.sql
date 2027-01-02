-- CreateTable
CREATE TABLE "career_share" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "handoffId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "records" TEXT[],
    "goals" TEXT[],
    "contact" BOOLEAN NOT NULL,
    "entries" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "career_share_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "career_proposal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "handoffId" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "number" INTEGER NOT NULL DEFAULT 1,
    "changes" INTEGER NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "keepUntil" TIMESTAMP(3) NOT NULL,
    "handledProposal" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "career_proposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "career_share_expiresAt_idx" ON "career_share"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "career_share_userId_clientId_handoffId_key" ON "career_share"("userId", "clientId", "handoffId");

-- CreateIndex
CREATE INDEX "career_proposal_keepUntil_idx" ON "career_proposal"("keepUntil");

-- CreateIndex
CREATE UNIQUE INDEX "career_proposal_userId_clientId_handoffId_proposalId_key" ON "career_proposal"("userId", "clientId", "handoffId", "proposalId");

-- AddForeignKey
ALTER TABLE "career_share" ADD CONSTRAINT "career_share_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "career_proposal" ADD CONSTRAINT "career_proposal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Stored resources and clients keep the scopes they were created with, so apps
-- could never ask for the Career details scopes. This only lets them ask:
-- consents and tokens are unchanged, and the user still has to approve.
UPDATE "oauth_resource"
SET "allowedScopes" = "allowedScopes" || ARRAY['career:read', 'career:propose']
WHERE "allowedScopes" @> ARRAY['review:read', 'review:propose']
  AND NOT "allowedScopes" && ARRAY['career:read', 'career:propose'];

UPDATE "oauth_client"
SET "scopes" = "scopes" || ARRAY['career:read', 'career:propose']
WHERE "scopes" @> ARRAY['review:read', 'review:propose']
  AND NOT "scopes" && ARRAY['career:read', 'career:propose'];

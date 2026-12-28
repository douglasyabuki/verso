-- Connections made during the fictional trial were not approved for real reviews,
-- so every app has to ask for permission again.
DELETE FROM "oauth_access_token";
DELETE FROM "oauth_refresh_token";
DELETE FROM "oauth_consent";

-- CreateTable
CREATE TABLE "agent_review" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "generation" INTEGER NOT NULL,
    "resumeId" TEXT NOT NULL,
    "resumeName" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "records" TEXT[],
    "review" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "pageCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "keepUntil" TIMESTAMP(3) NOT NULL,
    "proposal" TEXT,
    "proposalSha256" TEXT,
    "proposalNumber" INTEGER NOT NULL DEFAULT 0,
    "proposalEdits" INTEGER NOT NULL DEFAULT 0,
    "proposalAt" TIMESTAMP(3),

    CONSTRAINT "agent_review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_review_page" (
    "agentReviewId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "image" BYTEA NOT NULL,

    CONSTRAINT "agent_review_page_pkey" PRIMARY KEY ("agentReviewId","number")
);

-- CreateTable
CREATE TABLE "agent_usage" (
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "minuteStart" TIMESTAMP(3) NOT NULL,
    "minuteCount" INTEGER NOT NULL,
    "dayStart" TIMESTAMP(3) NOT NULL,
    "dayCount" INTEGER NOT NULL,
    "lastUsedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_usage_pkey" PRIMARY KEY ("userId","clientId")
);

-- CreateIndex
CREATE INDEX "agent_review_keepUntil_idx" ON "agent_review"("keepUntil");

-- CreateIndex
CREATE INDEX "agent_review_expiresAt_idx" ON "agent_review"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "agent_review_userId_operationId_key" ON "agent_review"("userId", "operationId");

-- CreateIndex
CREATE INDEX "agent_usage_lastUsedAt_idx" ON "agent_usage"("lastUsedAt");

-- AddForeignKey
ALTER TABLE "agent_review" ADD CONSTRAINT "agent_review_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_review_page" ADD CONSTRAINT "agent_review_page_agentReviewId_fkey" FOREIGN KEY ("agentReviewId") REFERENCES "agent_review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_usage" ADD CONSTRAINT "agent_usage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;


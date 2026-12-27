-- CreateTable
CREATE TABLE "review_link" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "resumeId" TEXT NOT NULL,
    "resumeName" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "records" TEXT[],
    "review" TEXT NOT NULL,
    "reviewSha256" TEXT NOT NULL,
    "reviewBytes" INTEGER NOT NULL,
    "pdf" BYTEA,
    "pdfSha256" TEXT,
    "pdfBytes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "review_link_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "review_link_token_key" ON "review_link"("token");

-- CreateIndex
CREATE INDEX "review_link_expiresAt_idx" ON "review_link"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "review_link_userId_operationId_key" ON "review_link"("userId", "operationId");

-- AddForeignKey
ALTER TABLE "review_link" ADD CONSTRAINT "review_link_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Download name captured with a private version, without `.pdf`. Existing versions
-- stay NULL and derive it from their frozen snapshot.
ALTER TABLE "resume_version" ADD COLUMN "pdfBaseFilename" TEXT;

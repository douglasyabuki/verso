-- Cutover to version shares. Legacy latest and numbered URLs keep serving their
-- current PDFs; automatic publishing ends, and the application no longer
-- accepts new legacy releases or moves a latest pointer.
UPDATE "public_link" SET "autoRelease" = false WHERE "autoRelease";

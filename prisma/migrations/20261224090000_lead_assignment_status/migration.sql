-- Each provider tracks its own progress on an assigned lead.
-- Additive only: existing rows take the default 'new'.
ALTER TABLE "lead_assignments" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'new';
ALTER TABLE "lead_assignments" ADD COLUMN "status_updated_at" TIMESTAMP(3);

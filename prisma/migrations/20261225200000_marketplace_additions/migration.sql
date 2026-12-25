-- AlterTable
ALTER TABLE "providers" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'active';

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "budget" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "urgency" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "lead_assignments" ADD COLUMN     "follow_up_at" TIMESTAMP(3),
ADD COLUMN     "note" TEXT NOT NULL DEFAULT '';


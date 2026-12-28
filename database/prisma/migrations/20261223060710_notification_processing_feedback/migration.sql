-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'notification_run_completed';
ALTER TYPE "NotificationType" ADD VALUE 'notification_run_failed';
ALTER TYPE "NotificationType" ADD VALUE 'notification_run_skipped';

-- AlterTable
ALTER TABLE "NotificationModel" ADD COLUMN     "notifyOnFailure" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyOnSkip" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifyOnSuccess" BOOLEAN NOT NULL DEFAULT false;

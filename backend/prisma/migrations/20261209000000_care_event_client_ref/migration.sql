-- AlterTable
ALTER TABLE "care_events" ADD COLUMN     "client_ref" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "care_events_client_ref_key" ON "care_events"("client_ref");


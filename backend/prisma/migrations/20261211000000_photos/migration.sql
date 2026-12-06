-- AlterTable
ALTER TABLE "care_event_attachments" ADD COLUMN     "uploaded_by" UUID;

-- CreateTable
CREATE TABLE "child_contract_photos" (
    "id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "child_contract_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "child_contract_photos_child_id_idx" ON "child_contract_photos"("child_id");

-- AddForeignKey
ALTER TABLE "child_contract_photos" ADD CONSTRAINT "child_contract_photos_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;


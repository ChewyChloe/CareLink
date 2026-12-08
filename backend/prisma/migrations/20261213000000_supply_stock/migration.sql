-- CreateTable
CREATE TABLE "supply_stocks" (
    "id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "item_name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "recorded_at" TIMESTAMPTZ NOT NULL,
    "recorded_by" UUID,
    "source" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supply_stocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supply_stocks_child_id_item_name_recorded_at_idx" ON "supply_stocks"("child_id", "item_name", "recorded_at");

-- AddForeignKey
ALTER TABLE "supply_stocks" ADD CONSTRAINT "supply_stocks_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

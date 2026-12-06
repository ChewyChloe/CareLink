-- 托育安排 (臨托 / 延托 / 夜托 requests from either side)
CREATE TABLE IF NOT EXISTS "care_arrangements" (
    "id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "care_date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "note" TEXT,
    "requested_by" UUID NOT NULL,
    "requested_role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "responded_by" UUID,
    "responded_at" TIMESTAMPTZ,
    "response_note" TEXT,
    "lock_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "care_arrangements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "care_arrangements_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "care_arrangements_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "care_arrangements_responded_by_fkey" FOREIGN KEY ("responded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "care_arrangements_child_id_care_date_idx" ON "care_arrangements"("child_id", "care_date");

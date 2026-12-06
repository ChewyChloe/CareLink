-- CreateTable
CREATE TABLE "child_rate_plans" (
    "child_id" UUID NOT NULL,
    "template" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "updated_by" UUID NOT NULL,
    "parent_checked_by" UUID,
    "parent_checked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "child_rate_plans_pkey" PRIMARY KEY ("child_id")
);

-- CreateTable
CREATE TABLE "child_absences" (
    "id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "receipt" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "child_absences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "child_bills" (
    "id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "extras" JSONB NOT NULL DEFAULT '[]',
    "cash_paid_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sent_bill" JSONB,
    "sent_hash" TEXT,
    "sent_by" UUID,
    "sent_at" TIMESTAMPTZ,
    "confirmed_by" UUID,
    "confirmed_at" TIMESTAMPTZ,
    "paid_at" TIMESTAMPTZ,
    "paid_method" TEXT,
    "lock_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "child_bills_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "child_absences_child_id_date_key" ON "child_absences"("child_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "child_bills_child_id_period_key" ON "child_bills"("child_id", "period");

-- AddForeignKey
ALTER TABLE "child_rate_plans" ADD CONSTRAINT "child_rate_plans_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "child_absences" ADD CONSTRAINT "child_absences_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "child_bills" ADD CONSTRAINT "child_bills_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


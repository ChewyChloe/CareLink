-- AlterTable
ALTER TABLE "users" ADD COLUMN     "city" TEXT;

-- CreateTable
CREATE TABLE "calendar_days" (
    "date" DATE NOT NULL,
    "is_holiday" BOOLEAN NOT NULL,
    "name" TEXT,
    "source" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "calendar_days_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "disaster_closures" (
    "id" UUID NOT NULL,
    "city" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "scope" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "fetched_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disaster_closures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holiday_overrides" (
    "id" UUID NOT NULL,
    "caregiver_user_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "is_holiday" BOOLEAN NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "holiday_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "disaster_closures_city_date_key" ON "disaster_closures"("city", "date");

-- CreateIndex
CREATE UNIQUE INDEX "holiday_overrides_caregiver_user_id_date_key" ON "holiday_overrides"("caregiver_user_id", "date");


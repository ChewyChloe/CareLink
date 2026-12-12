ALTER TABLE "access_grants" ADD COLUMN "partnership_id" UUID;
CREATE INDEX "access_grants_partnership_id_idx" ON "access_grants"("partnership_id");

CREATE TABLE "caregiver_partnerships" (
    "id" UUID NOT NULL,
    "inviter_id" UUID NOT NULL,
    "partner_id" UUID,
    "token_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ NOT NULL,
    "started_at" TIMESTAMPTZ,
    "ended_at" TIMESTAMPTZ,
    "ended_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "caregiver_partnerships_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "caregiver_partnerships_token_hash_key" ON "caregiver_partnerships"("token_hash");
CREATE INDEX "caregiver_partnerships_inviter_id_status_idx" ON "caregiver_partnerships"("inviter_id", "status");
CREATE INDEX "caregiver_partnerships_partner_id_status_idx" ON "caregiver_partnerships"("partner_id", "status");

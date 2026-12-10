ALTER TABLE "child_bills" ADD COLUMN "paid_claimed_at" TIMESTAMPTZ;
ALTER TABLE "child_bills" ADD COLUMN "paid_claimed_method" TEXT;

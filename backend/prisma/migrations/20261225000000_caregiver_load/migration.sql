-- AlterTable
ALTER TABLE "child_bills" ADD COLUMN     "hand_check" JSONB;

-- CreateTable
CREATE TABLE "bill_queries" (
    "id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "line_key" TEXT NOT NULL,
    "line_label" TEXT NOT NULL,
    "line_amount" INTEGER,
    "question" TEXT NOT NULL,
    "asked_by" UUID NOT NULL,
    "asked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answer" TEXT,
    "answered_by" UUID,
    "answered_at" TIMESTAMPTZ,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ,

    CONSTRAINT "bill_queries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "child_subsidies" (
    "child_id" UUID NOT NULL,
    "quasi_public" BOOLEAN NOT NULL DEFAULT false,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "birth_order" INTEGER NOT NULL DEFAULT 1,
    "amount" INTEGER,
    "fee_cap" INTEGER,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "child_subsidies_pkey" PRIMARY KEY ("child_id")
);

-- CreateTable
CREATE TABLE "caregiver_documents" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "due_date" DATE,
    "hours" INTEGER,
    "year" INTEGER,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "caregiver_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_tasks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "child_id" UUID,
    "kind" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "happened_at" TIMESTAMPTZ NOT NULL,
    "due_at" TIMESTAMPTZ NOT NULL,
    "done_at" TIMESTAMPTZ,
    "skipped_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "compliance_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bill_queries_child_id_period_idx" ON "bill_queries"("child_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX "caregiver_documents_user_id_kind_key" ON "caregiver_documents"("user_id", "kind");

-- CreateIndex
CREATE INDEX "compliance_tasks_user_id_done_at_skipped_at_idx" ON "compliance_tasks"("user_id", "done_at", "skipped_at");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_tasks_user_id_kind_ref_key" ON "compliance_tasks"("user_id", "kind", "ref");

-- AddForeignKey
ALTER TABLE "bill_queries" ADD CONSTRAINT "bill_queries_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "child_subsidies" ADD CONSTRAINT "child_subsidies_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compliance_tasks" ADD CONSTRAINT "compliance_tasks_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A question about a bill line and its answer are sealed in the child's chain like the bill itself.
CREATE FUNCTION ledger_query_text(q bill_queries) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('period', q.period, 'line', q.line_key, 'label', q.line_label, 'amount', q.line_amount,
    'question', q.question, 'by', q.asked_by, 'at', ledger_time(q.asked_at),
    'answer', q.answer, 'answered_by', q.answered_by, 'answered', ledger_time(q.answered_at),
    'status', q.status, 'closed_by', q.closed_by, 'closed', ledger_time(q.closed_at))::text
$$;

CREATE FUNCTION ledger_on_query() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR ledger_query_text(NEW) IS DISTINCT FROM ledger_query_text(OLD) THEN
    PERFORM ledger_append(NEW.child_id, 'BILL_QUERY', NEW.id, ledger_query_text(NEW), true);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER ledger_query AFTER INSERT OR UPDATE ON bill_queries FOR EACH ROW EXECUTE FUNCTION ledger_on_query();

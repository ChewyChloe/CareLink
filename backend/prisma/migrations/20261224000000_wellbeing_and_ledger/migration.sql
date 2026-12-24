-- CreateTable
CREATE TABLE "medication_orders" (
    "id" UUID NOT NULL,
    "child_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "medicine_name" TEXT NOT NULL,
    "dosage_text" TEXT NOT NULL,
    "note" TEXT,
    "due_at" TIMESTAMPTZ NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "seen_by" UUID,
    "seen_at" TIMESTAMPTZ,
    "done_by" UUID,
    "done_at" TIMESTAMPTZ,
    "skip_reason" TEXT,
    "care_event_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "medication_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_marks" (
    "child_id" UUID NOT NULL,
    "food" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "food_marks_pkey" PRIMARY KEY ("child_id","food")
);

-- CreateTable
CREATE TABLE "dev_answers" (
    "child_id" UUID NOT NULL,
    "stage" INTEGER NOT NULL,
    "side" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "answered_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "dev_answers_pkey" PRIMARY KEY ("child_id","stage","side","question")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "child_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "ref_id" UUID NOT NULL,
    "snapshot" TEXT,
    "content_hash" TEXT NOT NULL,
    "prev_hash" TEXT NOT NULL,
    "entry_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "medication_orders_child_id_due_at_idx" ON "medication_orders"("child_id", "due_at");

-- CreateIndex
CREATE INDEX "medication_orders_status_due_at_idx" ON "medication_orders"("status", "due_at");

-- CreateIndex
CREATE INDEX "ledger_entries_kind_ref_id_idx" ON "ledger_entries"("kind", "ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_child_id_seq_key" ON "ledger_entries"("child_id", "seq");

-- AddForeignKey
ALTER TABLE "medication_orders" ADD CONSTRAINT "medication_orders_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "food_marks" ADD CONSTRAINT "food_marks_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dev_answers" ADD CONSTRAINT "dev_answers_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- The hash chain (雜湊鏈). Written by the database itself, in the same transaction as the record,
-- so no part of the app can save a record and leave it out. Each entry hashes its own content and
-- the entry before it: changing or removing anything already in the chain shows up when it is checked.
-- ---------------------------------------------------------------------------
CREATE FUNCTION ledger_sha(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS
$$ SELECT encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

CREATE FUNCTION ledger_time(t TIMESTAMPTZ) RETURNS TEXT LANGUAGE sql IMMUTABLE AS
$$ SELECT COALESCE(to_char(t AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '') $$;

-- What an entry's own hash covers.
CREATE FUNCTION ledger_entry_sha(child UUID, seq INT, kind TEXT, ref UUID, content TEXT, prev TEXT, at TIMESTAMPTZ) RETURNS TEXT LANGUAGE sql IMMUTABLE AS
$$ SELECT ledger_sha(concat_ws('|', child::text, seq::text, kind, ref::text, content, prev, ledger_time(at))) $$;

CREATE FUNCTION ledger_revision_text(r care_event_revisions) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', r.id, 'event', r.care_event_id, 'type', e.event_type, 'no', r.revision_no, 'at', ledger_time(r.occurred_at), 'action', r.action,
    'payload', r.payload, 'reason', r.reason, 'replaces', r.supersedes_revision_id, 'by', r.confirmed_by, 'confirmed', ledger_time(r.confirmed_at))::text
  FROM care_events e WHERE e.id = r.care_event_id
$$;

CREATE FUNCTION ledger_audit_text(a audit_logs) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', a.id, 'actor', a.actor_user_id, 'action', a.action, 'type', a.resource_type, 'resource', a.resource_id,
    'version', a.resource_version, 'at', ledger_time(a.occurred_at), 'more', a.metadata_minimal)::text
$$;

CREATE FUNCTION ledger_bill_text(b child_bills, confirmed BOOLEAN) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN confirmed
    THEN jsonb_build_object('period', b.period, 'hash', b.sent_hash, 'bill', ledger_sha(COALESCE(b.sent_bill::text, '')), 'by', b.confirmed_by, 'at', ledger_time(b.confirmed_at))::text
    ELSE jsonb_build_object('period', b.period, 'hash', b.sent_hash, 'bill', ledger_sha(COALESCE(b.sent_bill::text, '')), 'by', b.sent_by, 'at', ledger_time(b.sent_at))::text END
$$;

CREATE FUNCTION ledger_medication_text(m medication_orders) RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('medicine', m.medicine_name, 'dose', m.dosage_text, 'note', m.note, 'due', ledger_time(m.due_at), 'by', m.created_by,
    'status', m.status, 'done_by', m.done_by, 'done', ledger_time(m.done_at), 'why', m.skip_reason, 'event', m.care_event_id)::text
$$;

CREATE FUNCTION ledger_append(child UUID, k TEXT, ref UUID, content TEXT, keep BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  last ledger_entries%ROWTYPE;
  n INT;
  prev TEXT;
  h TEXT;
  now_at TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF child IS NULL OR content IS NULL THEN RETURN; END IF;
  -- One writer at a time per child, so the chain never forks.
  PERFORM pg_advisory_xact_lock(hashtextextended('ledger:' || child::text, 0));
  -- A child being deleted takes its chain with it.
  IF NOT EXISTS (SELECT 1 FROM children WHERE id = child) THEN RETURN; END IF;
  SELECT * INTO last FROM ledger_entries WHERE child_id = child ORDER BY seq DESC LIMIT 1;
  n := COALESCE(last.seq, 0) + 1;
  prev := COALESCE(last.entry_hash, repeat('0', 64));
  h := ledger_sha(content);
  INSERT INTO ledger_entries (child_id, seq, kind, ref_id, snapshot, content_hash, prev_hash, entry_hash, created_at)
  VALUES (child, n, k, ref, CASE WHEN keep THEN content END, h, prev, ledger_entry_sha(child, n, k, ref, h, prev, now_at), now_at);
END $$;

CREATE FUNCTION ledger_audit_child(a audit_logs) RETURNS UUID LANGUAGE plpgsql STABLE AS $$
DECLARE c TEXT := a.metadata_minimal->>'child_id';
BEGIN
  IF a.resource_type = 'care_events' THEN RETURN (SELECT child_id FROM care_events WHERE id = a.resource_id); END IF;
  IF a.resource_type = 'draft_batches' THEN RETURN (SELECT child_id FROM draft_batches WHERE id = a.resource_id); END IF;
  IF c ~ '^[0-9a-fA-F-]{36}$' THEN RETURN c::uuid; END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION ledger_on_revision() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ledger_append((SELECT child_id FROM care_events WHERE id = NEW.care_event_id), 'REVISION', NEW.id, ledger_revision_text(NEW), false);
  RETURN NULL;
END $$;
CREATE TRIGGER ledger_revision AFTER INSERT ON care_event_revisions FOR EACH ROW EXECUTE FUNCTION ledger_on_revision();

CREATE FUNCTION ledger_on_audit() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ledger_append(ledger_audit_child(NEW), 'AUDIT', NEW.id, ledger_audit_text(NEW), false);
  RETURN NULL;
END $$;
CREATE TRIGGER ledger_audit AFTER INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION ledger_on_audit();

CREATE FUNCTION ledger_on_bill() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.sent_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.sent_at IS DISTINCT FROM OLD.sent_at) THEN
    PERFORM ledger_append(NEW.child_id, 'BILL_SENT', NEW.id, ledger_bill_text(NEW, false), true);
  END IF;
  IF NEW.confirmed_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at) THEN
    PERFORM ledger_append(NEW.child_id, 'BILL_CONFIRMED', NEW.id, ledger_bill_text(NEW, true), true);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER ledger_bill AFTER INSERT OR UPDATE ON child_bills FOR EACH ROW EXECUTE FUNCTION ledger_on_bill();

CREATE FUNCTION ledger_on_photo() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM ledger_append(OLD.child_id, 'CONTRACT_PHOTO_REMOVED', OLD.id, jsonb_build_object('key', OLD.object_key)::text, true);
  ELSE
    PERFORM ledger_append(NEW.child_id, 'CONTRACT_PHOTO', NEW.id, jsonb_build_object('key', NEW.object_key, 'size', NEW.size, 'by', NEW.uploaded_by)::text, true);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER ledger_photo AFTER INSERT OR DELETE ON child_contract_photos FOR EACH ROW EXECUTE FUNCTION ledger_on_photo();

CREATE FUNCTION ledger_on_medication() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR ledger_medication_text(NEW) IS DISTINCT FROM ledger_medication_text(OLD) THEN
    PERFORM ledger_append(NEW.child_id, 'MEDICATION', NEW.id, ledger_medication_text(NEW), true);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER ledger_medication AFTER INSERT OR UPDATE ON medication_orders FOR EACH ROW EXECUTE FUNCTION ledger_on_medication();

-- What was saved before today joins in time order. It is covered from now on, not from when it was made.
DO $$
DECLARE x RECORD;
BEGIN
  FOR x IN
    SELECT e.child_id AS child, 'REVISION' AS k, r.id AS ref, ledger_revision_text(r) AS content, false AS keep, r.confirmed_at AS at, r.revision_no AS n
      FROM care_event_revisions r JOIN care_events e ON e.id = r.care_event_id
    UNION ALL SELECT ledger_audit_child(a), 'AUDIT', a.id, ledger_audit_text(a), false, a.occurred_at, 0 FROM audit_logs a
    UNION ALL SELECT b.child_id, 'BILL_SENT', b.id, ledger_bill_text(b, false), true, b.sent_at, 0 FROM child_bills b WHERE b.sent_at IS NOT NULL
    UNION ALL SELECT b.child_id, 'BILL_CONFIRMED', b.id, ledger_bill_text(b, true), true, b.confirmed_at, 1 FROM child_bills b WHERE b.confirmed_at IS NOT NULL
    UNION ALL SELECT p.child_id, 'CONTRACT_PHOTO', p.id, jsonb_build_object('key', p.object_key, 'size', p.size, 'by', p.uploaded_by)::text, true, p.created_at, 0 FROM child_contract_photos p
    ORDER BY 1, 6, 7, 3
  LOOP
    PERFORM ledger_append(x.child, x.k, x.ref, x.content, x.keep);
  END LOOP;
END $$;

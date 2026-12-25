import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CareAccessBase } from '../care/care-access.base';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';

/** First 16 characters of the last entry's hash: enough to be unique, short enough to type from paper. */
export const CODE_LENGTH = 16;
export const shortCode = (hash: string) => hash.slice(0, CODE_LENGTH).toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');

export interface LedgerCheck {
  ok: boolean;
  count: number;
  /** When the first entry was sealed: older records are covered from then, not from when they were made. */
  since: string | null;
  last_at: string | null;
  code: string | null;
  hash: string | null;
  checked_at: string;
  problems: string[];
}

const KIND: Record<string, string> = {
  REVISION: '日常紀錄', AUDIT: '操作紀錄', BILL_SENT: '送出的帳單', BILL_CONFIRMED: '家長確認的帳單',
  CONTRACT_PHOTO: '契約照片', CONTRACT_PHOTO_REMOVED: '刪除契約照片', MEDICATION: '餵藥確認', BILL_QUERY: '帳單疑問與回覆',
};

interface Row { seq: number; kind: string; at: Date; linked: boolean; sealed: boolean; content: 'SAME' | 'CHANGED' | 'GONE' }

/**
 * Checks a child's chain by working every seal out again. The database does the sums with the same
 * functions that made them, so the text that is hashed is the same to the letter.
 */
@Injectable()
export class LedgerService extends CareAccessBase {
  constructor(prisma: PrismaService) { super(prisma); }

  async checkFor(userId: string, childId: string) {
    await this.assertChildAccess(childId, userId);
    return this.check(childId);
  }

  async check(childId: string, now = new Date()): Promise<LedgerCheck> {
    // One snapshot of the database for all the questions, so a record saved meanwhile is not taken for a gap.
    const { rows, last, loose, stale } = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Row[]>`
        SELECT x.seq, x.kind, x.created_at AS at,
               x.prev_hash = COALESCE(lag(x.entry_hash) OVER w, repeat('0', 64)) AND x.seq = COALESCE(lag(x.seq) OVER w, 0) + 1 AS linked,
               x.entry_hash = ledger_entry_sha(x.child_id, x.seq, x.kind, x.ref_id, x.content_hash, x.prev_hash, x.created_at) AS sealed,
               CASE WHEN x.content IS NULL THEN 'GONE' WHEN ledger_sha(x.content) = x.content_hash THEN 'SAME' ELSE 'CHANGED' END AS content
        FROM (
          SELECT l.*, CASE l.kind
            WHEN 'REVISION' THEN (SELECT ledger_revision_text(r) FROM care_event_revisions r WHERE r.id = l.ref_id)
            WHEN 'AUDIT' THEN (SELECT ledger_audit_text(a) FROM audit_logs a WHERE a.id = l.ref_id)
            ELSE l.snapshot END AS content
          FROM ledger_entries l WHERE l.child_id = ${childId}::uuid
        ) x WINDOW w AS (ORDER BY x.seq) ORDER BY x.seq`;
      const last = await tx.ledgerEntry.findFirst({ where: { child_id: childId }, orderBy: { seq: 'desc' } });
      // Rows that should have an entry and have none.
      const [{ n: loose }] = await tx.$queryRaw<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM care_event_revisions r JOIN care_events e ON e.id = r.care_event_id
        WHERE e.child_id = ${childId}::uuid AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.child_id = e.child_id AND l.kind = 'REVISION' AND l.ref_id = r.id)`;
      // Bills, medicine and photos may change: what stands now must be what was last sealed.
      const stale = await tx.$queryRaw<Array<{ kind: string }>>`
        SELECT l.kind FROM (
          SELECT DISTINCT ON (kind, ref_id) kind, ref_id, content_hash FROM ledger_entries
          WHERE child_id = ${childId}::uuid AND kind IN ('BILL_SENT', 'BILL_CONFIRMED', 'MEDICATION') ORDER BY kind, ref_id, seq DESC
        ) l
        LEFT JOIN child_bills b ON b.id = l.ref_id AND l.kind LIKE 'BILL%'
        LEFT JOIN medication_orders m ON m.id = l.ref_id AND l.kind = 'MEDICATION'
        WHERE CASE l.kind
          WHEN 'BILL_SENT' THEN b.id IS NULL OR (b.sent_at IS NOT NULL AND ledger_sha(ledger_bill_text(b, false)) <> l.content_hash)
          WHEN 'BILL_CONFIRMED' THEN b.id IS NULL OR (b.confirmed_at IS NOT NULL AND ledger_sha(ledger_bill_text(b, true)) <> l.content_hash)
          ELSE m.id IS NULL OR ledger_sha(ledger_medication_text(m)) <> l.content_hash END
        UNION ALL
        SELECT 'CONTRACT_PHOTO' FROM ledger_entries l WHERE l.child_id = ${childId}::uuid AND l.kind = 'CONTRACT_PHOTO'
          AND NOT EXISTS (SELECT 1 FROM child_contract_photos p WHERE p.id = l.ref_id)
          AND NOT EXISTS (SELECT 1 FROM ledger_entries d WHERE d.child_id = l.child_id AND d.kind = 'CONTRACT_PHOTO_REMOVED' AND d.ref_id = l.ref_id)`;
      return { rows, last, loose, stale };
    }, { isolationLevel: 'RepeatableRead' });

    const problems: string[] = [];
    const when = (d: Date) => `${taipeiDate(d)} ${taipeiTime(d)}`;
    for (const r of rows) {
      const name = `第 ${r.seq} 筆（${KIND[r.kind] || r.kind}，${when(r.at)}）`;
      if (!r.linked) problems.push(`${name}和前一筆接不起來`);
      else if (!r.sealed) problems.push(`${name}的封存碼對不上`);
      else if (r.content === 'GONE') problems.push(`${name}的內容不見了`);
      else if (r.content === 'CHANGED') problems.push(`${name}的內容和當初封存的不一樣`);
    }
    if (loose) problems.push(`有 ${loose} 筆日常紀錄沒有封存`);
    for (const s of stale) problems.push(`有一筆${KIND[s.kind]}和最後封存的不一樣`);
    return {
      ok: problems.length === 0, count: rows.length,
      since: rows[0]?.at.toISOString() || null, last_at: last?.created_at.toISOString() || null,
      code: last ? shortCode(last.entry_hash) : null, hash: last?.entry_hash || null,
      checked_at: now.toISOString(), problems: problems.slice(0, 20),
    };
  }

  /** Is the code printed on an older sheet still in the chain? If not, something before it was rewritten. */
  async find(userId: string, childId: string, raw: string) {
    await this.assertChildAccess(childId, userId);
    const code = (raw || '').replace(/[\s-]/g, '').toLowerCase();
    if (!new RegExp(`^[0-9a-f]{${CODE_LENGTH},64}$`).test(code)) throw new BadRequestException(`核對碼是 ${CODE_LENGTH} 個英數字，請照驗證單上的輸入`);
    const e = await this.prisma.ledgerEntry.findFirst({ where: { child_id: childId, entry_hash: { startsWith: code } } });
    if (!e) return { found: false as const };
    const after = await this.prisma.ledgerEntry.count({ where: { child_id: childId, seq: { gt: e.seq } } });
    const { ok, problems } = await this.check(childId);
    return { found: true as const, seq: e.seq, at: e.created_at.toISOString(), after, ok, problems };
  }
}

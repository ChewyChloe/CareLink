import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CareAccessBase } from '../care/care-access.base';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { CareFact, dayFacts } from './day-facts';
import { ageMonths, DEV_ANSWERS, DEV_DISCLAIMER, DEV_STAGES, DevSide, DevStage, stageAt, WHAT_TO_BRING } from './dev-check';
import { foodList } from './foods';
import { BASELINE_DAYS, findTrends } from './trends';
import { Card, devCard, devDoneCard } from './wellbeing.cards';

/** Before this Taipei time today is not over, so trends look at the days before it. */
export const TODAY_COUNTS_FROM = '20:00';
export const sideOf = (role: string): DevSide => (role === 'CAREGIVER' ? 'CAREGIVER' : 'PARENT');
const shift = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

@Injectable()
export class WellbeingService extends CareAccessBase {
  constructor(prisma: PrismaService) { super(prisma); }

  /** The current version of a child's records, without the ones taken back. */
  async facts(childId: string, o: { types?: string[]; from?: Date; to?: Date } = {}): Promise<CareFact[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; type: string; at: Date; payload: any }>>`
      SELECT e.id, e.event_type AS type, r.occurred_at AS at, r.payload
      FROM care_events e JOIN care_event_revisions r ON r.id = e.current_revision_id
      WHERE e.child_id = ${childId}::uuid AND r.action <> 'VOID'
        AND r.occurred_at >= ${o.from || new Date(0)} AND r.occurred_at < ${o.to || new Date('2200-01-01')}
      ORDER BY r.occurred_at`;
    return rows.filter((r) => !o.types || o.types.includes(r.type)).map((r) => ({ ...r, payload: r.payload || {} }));
  }

  // ── 趨勢 ──
  async trends(childId: string, now = new Date()) {
    const today = taipeiDate(now);
    const upTo = taipeiTime(now) >= TODAY_COUNTS_FROM ? today : shift(today, -1);
    // A day more, for sleep that crosses midnight.
    const from = new Date(`${shift(upTo, -(BASELINE_DAYS + 8))}T00:00:00+08:00`);
    return findTrends(dayFacts(await this.facts(childId, { from, to: now })), upTo);
  }

  async trendsFor(userId: string, childId: string) {
    await this.assertChildAccess(childId, userId);
    return this.trends(childId);
  }

  // ── 試敏清單 ──
  async foods(userId: string, childId: string) {
    await this.assertChildAccess(childId, userId);
    const [facts, marks] = await Promise.all([
      this.facts(childId, { types: ['MEAL', 'HEALTH', 'BOWEL_MOVEMENT', 'NOTE'] }),
      this.prisma.foodMark.findMany({ where: { child_id: childId } }),
    ]);
    return { foods: foodList(facts, marks) };
  }

  /** Either side may mark a food; null goes back to what the records say. */
  async markFood(userId: string, childId: string, food: string, status: 'OK' | 'WATCH' | 'AVOID' | null, note?: string) {
    await this.assertChildAccess(childId, userId);
    const name = food.trim();
    if (!name || name.length > 20) throw new BadRequestException('食材名稱要在 20 個字以內');
    const key = { child_id_food: { child_id: childId, food: name } };
    if (status === null) await this.prisma.foodMark.deleteMany({ where: { child_id: childId, food: name } });
    else {
      const data = { status, note: note?.trim() || null, updated_by: userId };
      await this.prisma.foodMark.upsert({ where: key, create: { child_id: childId, food: name, ...data }, update: data });
    }
    return this.foods(userId, childId);
  }

  // ── 發展小問題 ──
  async development(userId: string, childId: string, now = new Date()) {
    const grant = await this.assertChildAccess(childId, userId);
    const child = await this.prisma.child.findUniqueOrThrow({ where: { id: childId }, select: { display_alias: true, birth_date: true } });
    const side = sideOf(grant.role);
    const base = { side, disclaimer: DEV_DISCLAIMER, bring: WHAT_TO_BRING, answers: DEV_ANSWERS };
    if (!child.birth_date) return { ...base, months: null, stage: null, next: null, earlier: [] };
    const months = ageMonths(child.birth_date.toISOString().slice(0, 10), taipeiDate(now));
    const rows = await this.prisma.devAnswer.findMany({ where: { child_id: childId } });
    const view = (s: DevStage) => ({
      stage: s.stage, window: s.window,
      questions: s.questions.map((q) => {
        const of = (x: DevSide) => rows.find((r) => r.stage === s.stage && r.question === q.key && r.side === x)?.answer || null;
        return { ...q, caregiver: of('CAREGIVER'), parent: of('PARENT') };
      }),
    });
    const current = stageAt(months);
    const next = DEV_STAGES.find((s) => s.from > months) || null;
    return {
      ...base, months, stage: current ? view(current) : null, next: next ? { window: next.window, from: next.from } : null,
      earlier: DEV_STAGES.filter((s) => s.stage !== current?.stage && rows.some((r) => r.stage === s.stage)).map(view),
    };
  }

  async answerDev(userId: string, childId: string, stage: number, question: string, answer: string, now = new Date()): Promise<{ stage: DevStage; side: DevSide }> {
    const grant = await this.assertChildAccess(childId, userId);
    const s = DEV_STAGES.find((x) => x.stage === stage);
    if (!s || !s.questions.some((q) => q.key === question) || !(answer in DEV_ANSWERS)) throw new BadRequestException('沒有這一題');
    const child = await this.prisma.child.findUniqueOrThrow({ where: { id: childId }, select: { birth_date: true } });
    const current = child.birth_date ? stageAt(ageMonths(child.birth_date.toISOString().slice(0, 10), taipeiDate(now))) : null;
    // What was seen then stays as it was: a later answer would not be about that age.
    if (current?.stage !== stage) throw new BadRequestException('這個年齡的問題已經過了');
    const side = sideOf(grant.role);
    const data = { answer, answered_by: userId };
    await this.prisma.devAnswer.upsert({
      where: { child_id_stage_side_question: { child_id: childId, stage, side, question } },
      create: { child_id: childId, stage, side, question, ...data }, update: data,
    });
    return { stage: s, side };
  }

  /** The first question a side has not answered, as a card; the closing card when all are. */
  async devNext(childId: string, stage: DevStage, side: DevSide, first = false): Promise<{ done: boolean; card: Card }> {
    const [child, rows] = await Promise.all([
      this.prisma.child.findUniqueOrThrow({ where: { id: childId }, select: { id: true, display_alias: true } }),
      this.prisma.devAnswer.findMany({ where: { child_id: childId, stage: stage.stage, side }, select: { question: true } }),
    ]);
    const who = { id: child.id, name: child.display_alias || '寶寶' };
    const i = stage.questions.findIndex((q) => !rows.some((r) => r.question === q.key));
    return i < 0 ? { done: true, card: devDoneCard(who, stage) } : { done: false, card: devCard(who, stage, stage.questions[i], i + 1, first) };
  }
}

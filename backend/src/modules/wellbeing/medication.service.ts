import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { MedicationOrder } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CareAccessBase } from '../care/care-access.base';
import { TimelineService } from '../care/timeline.service';
import { taipeiDate, taipeiTime } from '../daily-summary/day-digest';
import { MedFace } from './wellbeing.cards';

export const WELLBEING_KIND = 'WELLBEING';
const MAX_DOSES = 12;
const MAX_AHEAD_MS = 14 * 864e5;
/** A dose can be reported this long before its time: earlier is most likely the wrong button. */
export const EARLY_MS = 60 * 60_000;
const OPEN = ['PENDING', 'SEEN'];

const isCaregiver = (role: string) => role === 'CAREGIVER';
const when = (d: Date, today: string) => (taipeiDate(d) === today ? taipeiTime(d) : `${Number(taipeiDate(d).slice(5, 7))}/${Number(taipeiDate(d).slice(8, 10))} ${taipeiTime(d)}`);

/**
 * 餵藥單, checked twice: the parents write the medicine, dose and times, the caregiver confirms having
 * read it, and after giving each dose reports it with one tap. The tap makes the medication record.
 * A dose can only be reported once, whoever taps, so two caregivers never give it twice unknowingly.
 */
@Injectable()
export class MedicationService extends CareAccessBase {
  constructor(prisma: PrismaService, private readonly timeline: TimelineService) { super(prisma); }

  async list(userId: string, childId: string, now = new Date()) {
    const grant = await this.assertChildAccess(childId, userId);
    const rows = await this.prisma.medicationOrder.findMany({
      where: { child_id: childId, due_at: { gte: new Date(now.getTime() - 14 * 864e5) } }, orderBy: { due_at: 'asc' }, take: 200,
    });
    return { side: isCaregiver(grant.role) ? 'CAREGIVER' : 'PARENT', orders: rows.map((r) => this.view(r)) };
  }

  private view(r: MedicationOrder) {
    return {
      id: r.id, medicine_name: r.medicine_name, dosage_text: r.dosage_text, note: r.note, due_at: r.due_at.toISOString(), status: r.status,
      seen_at: r.seen_at?.toISOString() || null, done_at: r.done_at?.toISOString() || null, skip_reason: r.skip_reason,
    };
  }

  async create(userId: string, childId: string, input: { medicine_name: string; dosage_text: string; note?: string; due_at: string[] }, now = new Date()) {
    const grant = await this.assertChildAccess(childId, userId);
    if (isCaregiver(grant.role)) throw new ForbiddenException('餵藥單要由家長填寫');
    const medicine = input.medicine_name.trim();
    const dosage = input.dosage_text.trim();
    if (!medicine || !dosage) throw new BadRequestException('請填寫藥名和劑量');
    const times = [...new Set(input.due_at.map((t) => new Date(t).getTime()))].sort((a, b) => a - b);
    if (!times.length || times.length > MAX_DOSES) throw new BadRequestException(`一次可以排 1 到 ${MAX_DOSES} 個時間`);
    if (times.some((t) => Number.isNaN(t) || t < now.getTime() - 5 * 60_000 || t > now.getTime() + MAX_AHEAD_MS)) throw new BadRequestException('時間要在現在之後、兩個禮拜以內');
    const same = await this.prisma.medicationOrder.findFirst({ where: { child_id: childId, medicine_name: medicine, status: { in: OPEN }, due_at: { in: times.map((t) => new Date(t)) } } });
    if (same) throw new ConflictException(`${medicine} ${taipeiTime(same.due_at)} 已經排過了`);
    const batch = randomUUID();
    await this.prisma.$transaction([
      this.prisma.medicationOrder.createMany({ data: times.map((t) => ({ child_id: childId, batch_id: batch, created_by: userId, medicine_name: medicine, dosage_text: dosage, note: input.note?.trim() || null, due_at: new Date(t) })) }),
      this.prisma.job.createMany({ data: [this.job('MED_NEW', batch)], skipDuplicates: true }),
    ]);
    return this.list(userId, childId, now);
  }

  job(type: string, ref: string) {
    return { kind: WELLBEING_KIND, dedupe_key: `${type}:${ref}`, status: 'READY', attempts: 0, payload_refs: { type, ref } };
  }

  private async order(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException('找不到這張餵藥單');
    const o = await this.prisma.medicationOrder.findUnique({ where: { id } });
    if (!o) throw new NotFoundException('找不到這張餵藥單');
    return o;
  }

  private async asCaregiver(userId: string, id: string) {
    const o = await this.order(id);
    const grant = await this.assertChildAccess(o.child_id, userId);
    if (!isCaregiver(grant.role)) throw new ForbiddenException('由保母回報');
    return o;
  }

  /** Taken back by the parents. The caregiver is told, since they may already have the bottle out. */
  async cancel(userId: string, id: string, now = new Date()) {
    const o = await this.order(id);
    const grant = await this.assertChildAccess(o.child_id, userId);
    if (isCaregiver(grant.role)) throw new ForbiddenException('餵藥單要由家長取消');
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.medicationOrder.updateMany({ where: { id, status: { in: OPEN } }, data: { status: 'CANCELLED', done_by: userId, done_at: now } });
      if (!res.count) throw new ConflictException('這次已經回報過，不能取消');
      await tx.job.createMany({ data: [this.job('MED_CANCELLED', id)], skipDuplicates: true });
    });
    return this.list(userId, o.child_id, now);
  }

  /** The caregiver has read it: every dose set together. */
  async seen(userId: string, id: string, now = new Date()) {
    const o = await this.asCaregiver(userId, id);
    await this.prisma.medicationOrder.updateMany({ where: { batch_id: o.batch_id, status: 'PENDING' }, data: { status: 'SEEN', seen_by: userId, seen_at: now } });
    const still = await this.prisma.medicationOrder.count({ where: { batch_id: o.batch_id, status: 'SEEN' } });
    return { childId: o.child_id, message: still ? '好，時間到會再提醒你' : '這張餵藥單已經沒有要餵的了' };
  }

  async given(userId: string, id: string, now = new Date()) {
    const o = await this.asCaregiver(userId, id);
    if (!OPEN.includes(o.status)) return this.alreadyDone(id, now);
    if (o.due_at.getTime() - now.getTime() > EARLY_MS) throw new BadRequestException(`還沒到餵藥時間（${when(o.due_at, taipeiDate(now))}）`);
    const claimed = await this.prisma.medicationOrder.updateMany({ where: { id, status: { in: OPEN } }, data: { status: 'GIVEN', done_by: userId, done_at: now, seen_at: o.seen_at || now, seen_by: o.seen_by || userId } });
    if (!claimed.count) return this.alreadyDone(id, now);
    try {
      const event = await this.timeline.createManualEvent(o.child_id, userId, {
        event_type: 'MEDICATION', occurred_at: now.toISOString(), client_ref: o.id,
        payload: { medication_name: o.medicine_name, dosage_text: o.dosage_text, administered_at: now.toISOString(), note: `照家長的餵藥單（${taipeiTime(o.due_at)}）` },
      });
      await this.prisma.medicationOrder.update({ where: { id }, data: { care_event_id: (event as any).event_id || (event as any).id || null } });
    } catch (e: any) {
      // Written down by hand already: the dose is reported, and there is no second record to make.
      if (!String(e?.message).startsWith('此紀錄已存在')) {
        await this.prisma.medicationOrder.update({ where: { id }, data: { status: o.status, done_by: null, done_at: null, seen_at: o.seen_at, seen_by: o.seen_by } });
        throw e;
      }
    }
    return { childId: o.child_id, message: `已記錄：${taipeiTime(now)} 餵了${o.medicine_name} ${o.dosage_text}` };
  }

  async skip(userId: string, id: string, reason?: string, now = new Date()) {
    const o = await this.asCaregiver(userId, id);
    const done = await this.prisma.$transaction(async (tx) => {
      const res = await tx.medicationOrder.updateMany({ where: { id, status: { in: OPEN } }, data: { status: 'SKIPPED', done_by: userId, done_at: now, skip_reason: reason?.trim().slice(0, 200) || null } });
      if (res.count) await tx.job.createMany({ data: [this.job('MED_SKIPPED', id)], skipDuplicates: true });
      return res.count;
    });
    if (!done) return this.alreadyDone(id, now);
    return { childId: o.child_id, message: `記下了，會告訴家長 ${taipeiTime(o.due_at)} 的${o.medicine_name}沒有餵` };
  }

  private async alreadyDone(id: string, now: Date) {
    const o = await this.order(id);
    const at = o.done_at ? when(o.done_at, taipeiDate(now)) : '';
    const said = o.status === 'GIVEN' ? `這次的${o.medicine_name} ${at} 已經餵過了，請不要再餵` : o.status === 'SKIPPED' ? `這次 ${at} 已經回報沒有餵` : '家長已經取消這次的藥，不用餵';
    return { childId: o.child_id, message: said };
  }

  /** The doses whose card is due now, and those nobody has reported half an hour later. */
  async due(now = new Date()) {
    const rows = await this.prisma.medicationOrder.findMany({ where: { status: { in: OPEN }, due_at: { lte: now, gt: new Date(now.getTime() - 3 * 3600_000) } }, select: { id: true, due_at: true } });
    return rows.map((r) => this.job(now.getTime() - r.due_at.getTime() >= 30 * 60_000 ? 'MED_LATE' : 'MED_DUE', r.id));
  }

  /** What a card shows. `whole` lists every open time of the batch. */
  async face(o: MedicationOrder, whole: boolean, now = new Date()): Promise<MedFace> {
    const child = await this.prisma.child.findUnique({ where: { id: o.child_id }, select: { display_alias: true } });
    const all = whole ? await this.prisma.medicationOrder.findMany({ where: { batch_id: o.batch_id, status: { in: OPEN } }, orderBy: { due_at: 'asc' } }) : [o];
    const today = taipeiDate(now);
    return { id: o.id, childId: o.child_id, child: child?.display_alias || '寶寶', medicine: o.medicine_name, dosage: o.dosage_text, note: o.note, times: all.map((x) => when(x.due_at, today)) };
  }
}

import { Injectable, Logger, ForbiddenException, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { StaticCommerceProvider } from './commerce/static-commerce.provider';
import { piecesIn } from './supply-forecast';

export interface CreateReminderInput {
  item_name: string;
  size?: string;
  quantity?: string;
  remaining_quantity?: string;
  due_at: string; // ISO 8601
  guardian_user_id?: string;
  draft_id?: string;
  /** When the parent hears about it; default the due time. */
  notify_at?: Date;
  /** Made by the diaper forecast: its 剩幾片 is an estimate, not a count. */
  auto?: boolean;
}

export interface CreateSupplyDraftInput {
  item_name: string;
  size?: string;
  quantity?: string;
  remaining_quantity?: string;
  due_at?: string;
  urgency?: string;
  temporal_status?: string;
  guardian_user_id?: string;
}

const ALLOWED_ITEM_NAMES = ['尿布', '濕紙巾', '奶粉', '換洗衣物', '其他'];

@Injectable()
export class SupplyReminderService {
  private readonly logger = new Logger(SupplyReminderService.name);
  private readonly commerceProvider: StaticCommerceProvider;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() commerceProvider?: StaticCommerceProvider,
  ) {
    this.commerceProvider = commerceProvider || new StaticCommerceProvider();
  }

  /**
   * Creates a supply reminder (SupplyTask) and schedules a SUPPLY_REMINDER Job.
   */
  async createReminder(caregiverId: string, childId: string, input: CreateReminderInput) {
    // 1. Validate item_name
    if (!ALLOWED_ITEM_NAMES.includes(input.item_name)) {
      throw new BadRequestException(`Invalid item_name. Allowed: ${ALLOWED_ITEM_NAMES.join(', ')}`);
    }

    // 2. Validate due_at
    const dueAt = new Date(input.due_at);
    if (isNaN(dueAt.getTime())) {
      throw new BadRequestException('Invalid due_at datetime');
    }

    // 3. Validate caregiver has active AccessGrant with HANDOFF_WRITE for this child
    const caregiverGrant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: caregiverId,
        child_id: childId,
        role: 'CAREGIVER',
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!caregiverGrant || !caregiverGrant.scopes.includes('HANDOFF_WRITE')) {
      throw new ForbiddenException('Caregiver does not have HANDOFF_WRITE access for this child');
    }

    // 4. Resolve & validate target guardian (specified or auto-resolved from child's active guardians)
    let targetGuardianUserId = input.guardian_user_id;
    let guardianGrant = null;

    if (targetGuardianUserId && targetGuardianUserId !== 'RESOLVE_FROM_RELATIONSHIP') {
      guardianGrant = await this.prisma.accessGrant.findFirst({
        where: {
          user_id: targetGuardianUserId,
          child_id: childId,
          role: 'GUARDIAN',
          revoked_at: null,
          OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
        },
        include: { user: { select: { id: true, line_sub: true, status: true } } },
      });

      if (!guardianGrant) {
        throw new ForbiddenException('Target user is not an active Guardian for this child');
      }
    } else {
      guardianGrant = await this.prisma.accessGrant.findFirst({
        where: {
          child_id: childId,
          role: 'GUARDIAN',
          revoked_at: null,
          OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
        },
        include: { user: { select: { id: true, line_sub: true, status: true } } },
      });

      if (!guardianGrant) {
        throw new NotFoundException('No active Guardian found for this child');
      }
      targetGuardianUserId = guardianGrant.user_id;
    }

    if (!guardianGrant.user || !guardianGrant.user.line_sub || guardianGrant.user.status !== 'ACTIVE') {
      throw new BadRequestException('Guardian does not have a valid LINE identity');
    }

    // 5. Resolve relationship_id
    const relationship = await this.prisma.careRelationship.findFirst({
      where: {
        child_id: childId,
        // a partner caregiver works under the other caregiver's relationship
        OR: [{ caregiver_user_id: caregiverId }, ...(caregiverGrant.relationship_id ? [{ id: caregiverGrant.relationship_id }] : [])],
        status: 'ACTIVE',
      },
    });

    if (!relationship) {
      throw new ForbiddenException('No active care relationship found');
    }

    // 6. Create SupplyTask + Job in transaction
    const result = await this.prisma.$transaction(async (tx) => {
      const supplyTask = await tx.supplyTask.create({
        data: {
          relationship_id: relationship.id,
          created_by: caregiverId,
          assigned_to: targetGuardianUserId!,
          item_name: input.item_name,
          size: input.size || null,
          quantity: input.quantity || null,
          remaining_quantity: input.remaining_quantity || null,
          draft_id: input.draft_id || null,
          due_at: dueAt,
          status: 'PENDING',
          lock_version: 1,
        },
      });

      const dedupeKey = `supply:${supplyTask.id}`;
      const job = await tx.job.create({
        data: {
          kind: 'SUPPLY_REMINDER',
          dedupe_key: dedupeKey,
          payload_refs: {
            supplyTaskId: supplyTask.id,
            guardianLineSub: guardianGrant.user.line_sub,
          },
          status: 'READY',
          attempts: 0,
          next_run_at: input.notify_at || dueAt,
        },
      });

      // "剩 20 片" said by someone is a count of the diapers at the caregiver's.
      const pieces = input.item_name === '尿布' && !input.auto ? piecesIn(input.remaining_quantity) : null;
      if (pieces !== null) {
        await tx.supplyStock.create({ data: { child_id: childId, item_name: '尿布', kind: 'COUNT', count: pieces, recorded_at: new Date(), recorded_by: caregiverId, source: input.draft_id ? 'LINE' : 'APP' } });
      }

      this.logger.log(
        `Supply reminder created: task=${supplyTask.id.slice(0, 8)}, job=${job.id.slice(0, 8)}, item=${input.item_name}, due=${dueAt.toISOString()}`,
      );

      return { supplyTask, jobId: job.id };
    });

    return result.supplyTask;
  }

  /**
   * Creates a SupplyDraft from AI candidate or manual input.
   * Does NOT write to production SupplyTask.
   */
  async createDraft(
    caregiverId: string,
    childId: string,
    input: CreateSupplyDraftInput,
    sourceMessageId?: string,
  ) {
    if (!ALLOWED_ITEM_NAMES.includes(input.item_name)) {
      throw new BadRequestException(`Invalid item_name. Allowed: ${ALLOWED_ITEM_NAMES.join(', ')}`);
    }

    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: caregiverId,
        child_id: childId,
        role: 'CAREGIVER',
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!grant || !grant.scopes.includes('HANDOFF_WRITE')) {
      throw new ForbiddenException('Caregiver does not have HANDOFF_WRITE access');
    }

    const relationship = await this.prisma.careRelationship.findFirst({
      where: {
        child_id: childId,
        OR: [{ caregiver_user_id: caregiverId }, ...(grant.relationship_id ? [{ id: grant.relationship_id }] : [])],
        status: 'ACTIVE',
      },
    });

    const dueAt = input.due_at ? new Date(input.due_at) : null;

    if (!this.prisma.supplyDraft?.create) {
      return {
        id: `draft-${Date.now()}`,
        item_name: input.item_name,
        size: input.size || null,
        quantity: input.quantity || null,
        remaining_quantity: input.remaining_quantity || null,
        status: 'PENDING_CONFIRMATION',
      };
    }

    return this.prisma.supplyDraft.create({
      data: {
        relationship_id: relationship?.id || null,
        child_id: childId,
        source_message_id: sourceMessageId || null,
        created_by: caregiverId,
        assigned_to: input.guardian_user_id || null,
        item_name: input.item_name,
        size: input.size || null,
        quantity: input.quantity || null,
        remaining_quantity: input.remaining_quantity || null,
        due_at: dueAt,
        urgency: input.urgency || 'NORMAL',
        temporal_status: input.temporal_status || 'ACTUAL',
        status: 'PENDING_CONFIRMATION',
        lock_version: 1,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
  }

  /**
   * Confirms a SupplyDraft and transitions it into a production SupplyTask.
   */
  async confirmDraft(
    userId: string,
    draftId: string,
    override?: { due_at?: string; quantity?: string; size?: string; guardian_user_id?: string },
  ) {
    if (!this.prisma.supplyDraft?.findUnique) {
      throw new NotFoundException('Supply draft not found');
    }

    const draft = await this.prisma.supplyDraft.findUnique({
      where: { id: draftId },
    });

    if (!draft) {
      throw new NotFoundException('Supply draft not found');
    }

    if (draft.status !== 'PENDING_CONFIRMATION') {
      throw new BadRequestException(`Supply draft is not pending confirmation: ${draft.status}`);
    }

    if (draft.temporal_status === 'NEGATED') {
      throw new BadRequestException('Cannot confirm a negated supply draft into a SupplyTask');
    }

    if (!draft.child_id) {
      throw new BadRequestException('Draft has no child associated');
    }

    const dueAtStr =
      override?.due_at ||
      (draft.due_at ? draft.due_at.toISOString() : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString());

    // 1. Create production SupplyTask
    const task = await this.createReminder(userId, draft.child_id, {
      item_name: draft.item_name,
      size: override?.size || draft.size || undefined,
      quantity: override?.quantity || draft.quantity || undefined,
      remaining_quantity: draft.remaining_quantity || undefined,
      due_at: dueAtStr,
      guardian_user_id: override?.guardian_user_id || draft.assigned_to || undefined,
      draft_id: draft.id,
    });

    // 2. Mark SupplyDraft as CONFIRMED
    await this.prisma.supplyDraft.update({
      where: { id: draftId },
      data: { status: 'CONFIRMED' },
    });

    return { draft: { ...draft, status: 'CONFIRMED' }, task };
  }

  /**
   * Cancels a pending SupplyDraft.
   */
  async cancelDraft(userId: string, draftId: string) {
    if (!this.prisma.supplyDraft?.findUnique) {
      throw new NotFoundException('Supply draft not found');
    }

    const draft = await this.prisma.supplyDraft.findUnique({
      where: { id: draftId },
    });

    if (!draft) {
      throw new NotFoundException('Supply draft not found');
    }
    // Only its writer, or someone who can see the child, may take it back.
    if (draft.created_by !== userId) {
      const grant = draft.child_id ? await this.prisma.accessGrant.findFirst({
        where: { user_id: userId, child_id: draft.child_id, revoked_at: null, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] },
      }) : null;
      if (!grant) throw new NotFoundException('Supply draft not found');
    }

    if (draft.status !== 'PENDING_CONFIRMATION') {
      throw new BadRequestException(`Cannot cancel draft in state: ${draft.status}`);
    }

    return this.prisma.supplyDraft.update({
      where: { id: draftId },
      data: { status: 'CANCELLED' },
    });
  }

  /**
   * Lists pending supply drafts for a child.
   */
  async listDrafts(userId: string, childId: string) {
    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: userId,
        child_id: childId,
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!grant) {
      throw new ForbiddenException('No access to this child');
    }

    if (!this.prisma.supplyDraft?.findMany) {
      return [];
    }

    return this.prisma.supplyDraft.findMany({
      where: {
        child_id: childId,
        status: 'PENDING_CONFIRMATION',
      },
      orderBy: { created_at: 'desc' },
    });
  }

  /**
   * Gets deterministic commerce recommendations for a given supply task.
   * Adheres strictly to data minimization (never exposes child personal data).
   */
  async getRecommendationsForTask(
    userId: string,
    supplyTaskId: string,
    preferredBrand?: string,
  ) {
    const task = await this.prisma.supplyTask.findUnique({
      where: { id: supplyTaskId },
      include: { relationship: { select: { child_id: true } } },
    });

    if (!task) {
      throw new NotFoundException('Supply task not found');
    }

    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: userId,
        child_id: task.relationship.child_id,
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!grant) {
      throw new ForbiddenException('No access to this child');
    }

    return this.commerceProvider.getRecommendations({
      itemCategory: task.item_name,
      size: task.size,
      quantity: task.quantity,
      dueDate: task.due_at,
      preferredBrand,
    });
  }

  /**
   * Lists supply reminders for a child, with computed reminder_sent.
   */
  async listByChild(userId: string, childId: string) {
    // Validate user has any active AccessGrant for child
    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: userId,
        child_id: childId,
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!grant) {
      throw new ForbiddenException('No access to this child');
    }

    // Find all relationships for this child where user is involved
    const relationships = await this.prisma.careRelationship.findMany({
      where: {
        child_id: childId,
        status: 'ACTIVE',
      },
      select: { id: true },
    });

    const relationshipIds = relationships.map((r) => r.id);

    const tasks = await this.prisma.supplyTask.findMany({
      where: {
        relationship_id: { in: relationshipIds },
        status: { not: 'CANCELLED' },
      },
      orderBy: { created_at: 'desc' },
      take: 20,
    });

    // Compute reminder_sent from Job state
    const taskIds = tasks.map((t) => t.id);
    const jobs = taskIds.length > 0
      ? await this.prisma.job.findMany({
          where: {
            kind: 'SUPPLY_REMINDER',
            dedupe_key: { in: taskIds.map((id) => `supply:${id}`) },
          },
          select: { dedupe_key: true, status: true },
        })
      : [];

    const sentJobSet = new Set(
      jobs.filter((j) => j.status === 'SUCCEEDED').map((j) => j.dedupe_key.replace('supply:', '')),
    );

    return tasks.map((t) => ({
      ...t,
      reminder_sent: sentJobSet.has(t.id),
    }));
  }

  /**
   * Guardian marks a supply reminder as prepared (PENDING → PACKED).
   */
  async markPacked(guardianUserId: string, supplyTaskId: string) {
    const task = await this.prisma.supplyTask.findUnique({
      where: { id: supplyTaskId },
      include: { relationship: { select: { child_id: true } } },
    });

    if (!task) {
      throw new NotFoundException('Supply reminder not found');
    }

    // Authorization: must be the assigned guardian
    if (task.assigned_to !== guardianUserId) {
      throw new ForbiddenException('Only the assigned guardian can mark this as prepared');
    }

    // Verify guardian has active AccessGrant for this child
    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: guardianUserId,
        child_id: task.relationship.child_id,
        role: 'GUARDIAN',
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!grant) {
      throw new ForbiddenException('Guardian access grant expired or revoked');
    }

    if (task.status !== 'PENDING') {
      throw new BadRequestException(`Cannot mark as prepared: current status is ${task.status}`);
    }

    return this.prisma.supplyTask.update({
      where: { id: supplyTaskId },
      data: {
        status: 'PACKED',
        packed_at: new Date(),
      },
    });
  }

  /**
   * Caregiver confirms receipt of supply (PACKED → RECEIVED).
   */
  async markReceived(caregiverId: string, supplyTaskId: string) {
    const task = await this.prisma.supplyTask.findUnique({
      where: { id: supplyTaskId },
      include: { relationship: { select: { child_id: true } } },
    });

    if (!task) {
      throw new NotFoundException('Supply reminder not found');
    }

    // Verify caregiver has AccessGrant for child
    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: caregiverId,
        child_id: task.relationship.child_id,
        role: 'CAREGIVER',
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!grant) {
      throw new ForbiddenException('Caregiver does not have access to this child');
    }

    if (task.status !== 'PACKED') {
      throw new BadRequestException(`Cannot confirm receipt: current status is ${task.status}`);
    }

    const received = await this.prisma.supplyTask.update({
      where: { id: supplyTaskId },
      data: {
        status: 'RECEIVED',
        received_at: new Date(),
      },
    });
    // A delivery of "60片" adds to the diapers at the caregiver's.
    const pieces = task.item_name === '尿布' ? piecesIn(task.quantity) : null;
    if (pieces !== null) {
      await this.prisma.supplyStock.create({ data: { child_id: task.relationship.child_id, item_name: '尿布', kind: 'ADD', count: pieces, recorded_at: received.received_at!, recorded_by: caregiverId, source: 'RECEIVED' } });
    }
    return received;
  }

  /**
   * Cancel a supply reminder.
   */
  async cancel(userId: string, supplyTaskId: string) {
    const task = await this.prisma.supplyTask.findUnique({
      where: { id: supplyTaskId },
      include: { relationship: { select: { child_id: true } } },
    });

    if (!task) {
      throw new NotFoundException('Supply reminder not found');
    }

    // Verify user has AccessGrant for child
    const grant = await this.prisma.accessGrant.findFirst({
      where: {
        user_id: userId,
        child_id: task.relationship.child_id,
        revoked_at: null,
        OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }],
      },
    });

    if (!grant) {
      throw new ForbiddenException('No access to this child');
    }

    if (task.status === 'CANCELLED' || task.status === 'RECEIVED') {
      throw new BadRequestException(`Cannot cancel: current status is ${task.status}`);
    }

    // Cancel SupplyTask
    const updated = await this.prisma.supplyTask.update({
      where: { id: supplyTaskId },
      data: { status: 'CANCELLED' },
    });

    // Mark corresponding Job DEAD if still READY/RETRY
    await this.prisma.job.updateMany({
      where: {
        kind: 'SUPPLY_REMINDER',
        // The first reminder and any queued follow-ups.
        OR: [{ dedupe_key: `supply:${supplyTaskId}` }, { dedupe_key: { startsWith: `supply:${supplyTaskId}:followup:` } }],
        status: { in: ['READY', 'RETRY'] },
      },
      data: {
        status: 'DEAD',
        last_error_code: 'TASK_CANCELLED',
      },
    });

    return updated;
  }
}

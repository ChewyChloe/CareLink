import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { TimelineItemDto } from './timeline.dto';
import { CreateManualEventDto } from './manual-entry.dto';
import { validateEventPayload } from './event-payload.schemas';
import { CareAccessBase } from './care-access.base';
import { formatProvenanceText } from './timeline-helpers';
import { queueEventNotices } from '../notifications/event-notice';

@Injectable()
export class ManualEventService extends CareAccessBase {
  /**
   * Creates a manual care event. Bypasses DraftBatch.
   * Requires CARE_WRITE permission, discriminated schema validation, and audit trail.
   */
  async createManualEvent(
    childId: string,
    userId: string,
    dto: CreateManualEventDto,
  ): Promise<TimelineItemDto> {
    const grant = await this.assertChildAccess(childId, userId);

    const hasCareWrite =
      grant.role === 'CAREGIVER' ||
      (Array.isArray(grant.scopes) && grant.scopes.includes('CARE_WRITE'));

    if (!hasCareWrite) {
      throw new ForbiddenException('User lacks CARE_WRITE permission to manually record events.');
    }

    if (!dto.event_type) {
      throw new BadRequestException('event_type is required');
    }

    // Validate payload against discriminated schema
    const validatedPayload = validateEventPayload(dto.event_type, dto.payload || {});

    // Ensure amount consistency for FEED
    if (dto.event_type === 'FEED') {
      const amt = validatedPayload.amount !== undefined ? validatedPayload.amount : validatedPayload.amount_ml;
      if (amt !== undefined) {
        validatedPayload.amount = amt;
        validatedPayload.amount_ml = amt;
      }
    }

    const occurredAt = this.resolveOccurredAt(dto.occurred_at);
    if (isNaN(occurredAt.getTime())) {
      throw new BadRequestException('Invalid or missing occurred_at timestamp');
    }

    // Resolve CareRelationship
    let relationshipId = grant.relationship_id;
    if (!relationshipId) {
      const rel = await this.prisma.careRelationship.findFirst({
        where: {
          child_id: childId,
          caregiver_user_id: userId,
          status: 'ACTIVE',
        },
      });
      if (rel) {
        relationshipId = rel.id;
      } else {
        const anyRel = await this.prisma.careRelationship.findFirst({
          where: {
            child_id: childId,
            status: 'ACTIVE',
          },
        });
        if (anyRel) {
          relationshipId = anyRel.id;
        }
      }
    }

    if (!relationshipId) {
      throw new BadRequestException('No active CareRelationship found for this child');
    }

    // If guardian_instruction_id is provided, validate authority lifecycle
    let attachedInstruction: any = null;
    if (dto.guardian_instruction_id) {
      attachedInstruction = await this.prisma.guardianInstruction.findUnique({
        where: { id: dto.guardian_instruction_id },
      });

      if (!attachedInstruction) {
        throw new BadRequestException('Guardian instruction not found');
      }

      if (attachedInstruction.child_id !== childId) {
        throw new BadRequestException('Guardian instruction belongs to a different child');
      }

      if (attachedInstruction.revoked_at) {
        throw new BadRequestException('Cannot attach a revoked guardian instruction');
      }
      if (dto.event_type === 'MEDICATION' && attachedInstruction.instruction_type !== 'MEDICATION') throw new BadRequestException('A comment or pickup note is not medication authorization');
    }

    const now = new Date();
    const temporalStatus =
      dto.temporal_status || (dto.event_type === 'PLANNED_PICKUP' ? 'PLANNED' : 'ACTUAL');

    const result = await this.prisma.$transaction(async (tx) => {
      const careEvent = await tx.careEvent.create({
        data: {
          child_id: childId,
          relationship_id: relationshipId!,
          created_by: userId,
          event_type: dto.event_type,
          source_type: 'MANUAL',
          source_message_id: null,
          guardian_instruction_id: dto.guardian_instruction_id || null,
        },
      });

      const payloadToStore = {
        ...validatedPayload,
        temporal_status: temporalStatus,
      };

      const revision = await tx.careEventRevision.create({
        data: {
          care_event_id: careEvent.id,
          revision_no: 1,
          occurred_at: occurredAt,
          payload: payloadToStore,
          action: 'RECORD',
          confirmed_by: userId,
          confirmed_at: now,
        },
      });

      await tx.careEvent.update({
        where: { id: careEvent.id },
        data: { current_revision_id: revision.id },
      });

      // Attendance session management
      if (dto.event_type === 'CHECK_IN') {
        const openSession = await tx.attendanceSession.findFirst({
          where: {
            relationship_id: relationshipId!,
            status: 'OPEN',
          },
        });
        if (!openSession) {
          const newSession = await tx.attendanceSession.create({
            data: {
              relationship_id: relationshipId!,
              status: 'OPEN',
              check_in_event_id: careEvent.id,
            },
          });
          await tx.careEvent.update({
            where: { id: careEvent.id },
            data: { attendance_session_id: newSession.id },
          });
        } else {
          await tx.careEvent.update({
            where: { id: careEvent.id },
            data: { attendance_session_id: openSession.id },
          });
        }
      } else if (dto.event_type === 'CHECK_OUT') {
        const openSession = await tx.attendanceSession.findFirst({
          where: {
            relationship_id: relationshipId!,
            status: 'OPEN',
          },
          orderBy: { created_at: 'desc' },
        });
        if (openSession) {
          await tx.attendanceSession.update({
            where: { id: openSession.id },
            data: {
              status: 'CLOSED',
              check_out_event_id: careEvent.id,
            },
          });
          await tx.careEvent.update({
            where: { id: careEvent.id },
            data: { attendance_session_id: openSession.id },
          });
        }
      }

      // AuditLog entry
      await tx.auditLog.create({
        data: {
          actor_user_id: userId,
          action: 'MANUAL_CREATE_EVENT',
          resource_type: 'care_events',
          resource_id: careEvent.id,
          resource_version: 1,
          metadata_minimal: {
            event_type: dto.event_type,
            occurred_at: occurredAt.toISOString(),
          },
        },
      });

      return { careEvent, revision };
    });

    // Tell the parents about important records; the record is saved either way.
    await queueEventNotices(this.prisma, [result.careEvent]).catch((e) =>
      this.logger.warn(`event notice not queued for ${result.careEvent.id}: ${e.message}`));

    this.logger.log(
      `Manual care event created: ${result.careEvent.id} (${dto.event_type}) for child ${childId}`,
    );

    return {
      event_id: result.careEvent.id,
      child_id: result.careEvent.child_id,
      revision_no: result.revision.revision_no,
      event_type: result.careEvent.event_type,
      temporal_status: temporalStatus,
      occurred_at: result.revision.occurred_at.toISOString(),
      payload: (result.revision.payload || {}) as Record<string, any>,
      status: 'RECORDED',
      action: 'RECORD',
      reason: null,
      supersedes_revision_id: null,
      confirmed_by: result.revision.confirmed_by,
      confirmed_at: result.revision.confirmed_at.toISOString(),
      attendance_session_id: result.careEvent.attendance_session_id,
      source_type: 'MANUAL',
      source_message_id: null,
      guardian_instruction_id: result.careEvent.guardian_instruction_id,
      provenance_text: formatProvenanceText('MANUAL', attachedInstruction),
    };
  }
}

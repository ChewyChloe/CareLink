import { Injectable, NotFoundException, ForbiddenException, BadRequestException, ConflictException } from '@nestjs/common';
import { TimelineItemDto, EventRevisionHistoryDto, CreateEventCorrectionDto } from './timeline.dto';
import { validateEventPayload } from './event-payload.schemas';
import { CareAccessBase } from './care-access.base';
import { formatProvenanceText } from './timeline-helpers';
import { queueEventChangeNotice } from '../notifications/event-notice';

@Injectable()
export class EventCorrectionService extends CareAccessBase {
  /**
   * Retrieves complete revision history for a CareEvent.
   * Only accessible by users authorized for the child.
   */
  async getEventHistory(eventId: string, userId: string): Promise<EventRevisionHistoryDto> {
    const careEvent = await this.prisma.careEvent.findUnique({
      where: { id: eventId },
      include: {
        revisions: {
          orderBy: { revision_no: 'asc' },
        },
        guardian_instruction: true,
      },
    });

    if (!careEvent) {
      throw new NotFoundException('Event not found or access denied');
    }

    await this.assertChildAccess(careEvent.child_id, userId);

    return {
      event_id: careEvent.id,
      child_id: careEvent.child_id,
      event_type: careEvent.event_type,
      current_revision_id: careEvent.current_revision_id || '',
      source_type: careEvent.source_type,
      source_message_id: careEvent.source_message_id,
      guardian_instruction_id: careEvent.guardian_instruction_id,
      provenance_text: formatProvenanceText(careEvent.source_type, careEvent.guardian_instruction),
      revisions: careEvent.revisions.map((r) => ({
        id: r.id,
        revision_no: r.revision_no,
        occurred_at: r.occurred_at.toISOString(),
        payload: (r.payload || {}) as Record<string, any>,
        action: r.action,
        reason: r.reason,
        supersedes_revision_id: r.supersedes_revision_id,
        confirmed_by: r.confirmed_by,
        confirmed_at: (r.confirmed_at ? new Date(r.confirmed_at) : new Date()).toISOString(),
      })),
    };
  }
  /**
   * Creates a new CareEventRevision for a CareEvent (CORRECT or VOID).
   * Enforces optimistic concurrency control (OCC), invariant validation, and audit trail preservation.
   * Never overwrites or deletes old revisions.
   */
  async createCorrection(
    eventId: string,
    userId: string,
    dto: CreateEventCorrectionDto,
  ): Promise<TimelineItemDto> {
    const careEvent = await this.prisma.careEvent.findUnique({
      where: { id: eventId },
      include: {
        relationship: true,
        guardian_instruction: true,
        revisions: {
          orderBy: { revision_no: 'desc' },
        },
      },
    });

    if (!careEvent) {
      throw new NotFoundException('Event not found or access denied');
    }

    const grant = await this.assertChildAccess(careEvent.child_id, userId);

    // Resolve current revision
    const currentRev =
      careEvent.revisions.find((r) => r.id === careEvent.current_revision_id) ||
      careEvent.revisions[0];

    if (!currentRev) {
      throw new BadRequestException('CareEvent has no existing revision to correct');
    }

    if (grant.role === 'PARENT') {
      throw new ForbiddenException(
        'Guardians cannot directly overwrite caregiver-confirmed events. Please submit a correction request.',
      );
    }

    const hasCareWrite =
      grant.role === 'CAREGIVER' ||
      (Array.isArray(grant.scopes) && grant.scopes.includes('CARE_WRITE'));

    if (!hasCareWrite) {
      throw new ForbiddenException('User lacks CARE_WRITE permission to modify care events.');
    }

    if (careEvent.relationship) {
      // The caregiver of the relationship, or their partner who works under it.
      if (careEvent.relationship.caregiver_user_id !== userId && grant.relationship_id !== careEvent.relationship_id) {
        throw new ForbiddenException(
          'Only the assigned caregiver for this relationship can modify this care event.',
        );
      }

      if (
        careEvent.relationship.status !== 'ACTIVE' ||
        (careEvent.relationship.ends_at && careEvent.relationship.ends_at <= new Date())
      ) {
        throw new ForbiddenException(
          'Caregiver relationship is no longer active. Modification denied.',
        );
      }
    }

    if (!dto.reason || !dto.reason.trim()) {
      throw new BadRequestException('A non-empty reason is required for correction or void');
    }

    if (
      dto.expected_revision_no !== undefined &&
      currentRev.revision_no !== dto.expected_revision_no
    ) {
      throw new ConflictException(
        `Revision conflict: Expected revision ${dto.expected_revision_no}, but current is ${currentRev.revision_no}.`,
      );
    }

    if (currentRev.action === 'VOID') {
      throw new BadRequestException('Cannot modify or correct an event that is already VOID.');
    }

    const newOccurredAt = dto.occurred_at ? new Date(dto.occurred_at) : currentRev.occurred_at;
    if (isNaN(newOccurredAt.getTime())) {
      throw new BadRequestException('Invalid occurred_at timestamp');
    }

    if (dto.action === 'CORRECT') {
      if (careEvent.event_type === 'CHECK_IN' && careEvent.attendance_session_id) {
        const session = await this.prisma.attendanceSession.findUnique({
          where: { id: careEvent.attendance_session_id },
        });
        if (session && session.check_out_event_id) {
          const checkOutEv = await this.prisma.careEvent.findUnique({
            where: { id: session.check_out_event_id },
            include: { revisions: true },
          });
          const checkOutRev = checkOutEv?.revisions.find(
            (r) => r.id === checkOutEv.current_revision_id,
          );
          if (checkOutRev && checkOutRev.occurred_at <= newOccurredAt) {
            throw new BadRequestException(
              'Attendance session invariant failed: CHECK_IN time cannot be after or equal to CHECK_OUT time.',
            );
          }
        }
      } else if (careEvent.event_type === 'CHECK_OUT' && careEvent.attendance_session_id) {
        const session = await this.prisma.attendanceSession.findUnique({
          where: { id: careEvent.attendance_session_id },
        });
        if (session && session.check_in_event_id) {
          const checkInEv = await this.prisma.careEvent.findUnique({
            where: { id: session.check_in_event_id },
            include: { revisions: true },
          });
          const checkInRev = checkInEv?.revisions.find(
            (r) => r.id === checkInEv.current_revision_id,
          );
          if (checkInRev && checkInRev.occurred_at >= newOccurredAt) {
            throw new BadRequestException(
              'Attendance session invariant failed: CHECK_OUT time cannot be before or equal to CHECK_IN time.',
            );
          }
        }
      }
    }

    let payloadToStore = (currentRev.payload || {}) as Record<string, any>;
    if (dto.action === 'CORRECT' && dto.payload) {
      payloadToStore = validateEventPayload(careEvent.event_type, {
        ...payloadToStore,
        ...dto.payload,
      });
    }

    const nextRevisionNo = currentRev.revision_no + 1;
    const now = new Date();

    const newRev = await this.prisma.$transaction(async (tx) => {
      const createdRevision = await tx.careEventRevision.create({
        data: {
          care_event_id: careEvent.id,
          revision_no: nextRevisionNo,
          occurred_at: newOccurredAt,
          payload: payloadToStore,
          action: dto.action,
          reason: dto.reason.trim(),
          supersedes_revision_id: currentRev.id,
          confirmed_by: userId,
          confirmed_at: now,
        },
      });

      await tx.careEvent.update({
        where: { id: careEvent.id },
        data: { current_revision_id: createdRevision.id },
      });

      if (dto.action === 'VOID' && careEvent.attendance_session_id) {
        if (careEvent.event_type === 'CHECK_IN' || careEvent.event_type === 'CHECK_OUT') {
          await tx.attendanceSession.update({
            where: { id: careEvent.attendance_session_id },
            data: { status: 'VOID' },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actor_user_id: userId,
          action: dto.action === 'VOID' ? 'CARE_EVENT_VOID' : 'CARE_EVENT_CORRECT',
          resource_type: 'care_events',
          resource_id: careEvent.id,
          resource_version: nextRevisionNo,
          metadata_minimal: {
            reason: dto.reason.trim(),
            previousRevisionNo: currentRev.revision_no,
            action: dto.action,
          },
        },
      });

      return createdRevision;
    });

    this.logger.log(
      `Created revision ${newRev.revision_no} (${newRev.action}) for CareEvent ${careEvent.id}`,
    );
    await queueEventChangeNotice(this.prisma, careEvent, newRev.revision_no, newRev.action === 'VOID' ? 'WITHDRAWN' : 'CORRECTED').catch((e) =>
      this.logger.warn(`change notice not queued for ${careEvent.id}: ${e.message}`),
    );

    const temporalStatus =
      payloadToStore.temporal_status === 'PLANNED' || careEvent.event_type === 'PLANNED_PICKUP'
        ? 'PLANNED'
        : 'ACTUAL';

    const status = newRev.action === 'VOID' ? 'VOID' : 'CORRECTED';

    return {
      event_id: careEvent.id,
      child_id: careEvent.child_id,
      revision_no: newRev.revision_no,
      event_type: careEvent.event_type,
      temporal_status: temporalStatus,
      occurred_at: newRev.occurred_at.toISOString(),
      payload: (newRev.payload || {}) as Record<string, any>,
      status,
      action: newRev.action as any,
      reason: newRev.reason,
      supersedes_revision_id: newRev.supersedes_revision_id,
      confirmed_by: newRev.confirmed_by,
      confirmed_at: newRev.confirmed_at.toISOString(),
      attendance_session_id: careEvent.attendance_session_id,
      source_type: careEvent.source_type,
      source_message_id: careEvent.source_message_id,
      guardian_instruction_id: careEvent.guardian_instruction_id,
      provenance_text: formatProvenanceText(careEvent.source_type, careEvent.guardian_instruction),
    };
  }
}

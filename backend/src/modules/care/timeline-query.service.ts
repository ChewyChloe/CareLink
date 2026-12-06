import { Injectable } from '@nestjs/common';
import { TimelineQueryDto, TimelineItemDto, TimelineResponseDto } from './timeline.dto';
import { CareAccessBase } from './care-access.base';
import { formatProvenanceText } from './timeline-helpers';

@Injectable()
export class TimelineQueryService extends CareAccessBase {
  /**
   * Retrieves confirmed CareEvents for a child with cursor pagination and sanitized DTOs.
   * Only returns confirmed events with valid revisions.
   * Never returns DraftBatches, cancelled drafts, or raw AI output.
   */
  async getTimeline(
    childId: string,
    userId: string,
    query: TimelineQueryDto,
  ): Promise<TimelineResponseDto> {
    await this.assertChildAccess(childId, userId);

    const limit = Math.min(Math.max(Number(query.limit) || 20, 1), 50);

    // Date range resolution
    let fromDate: Date | undefined = query.from ? new Date(query.from) : undefined;
    let toDate: Date | undefined = query.to ? new Date(query.to) : undefined;

    let targetDateKey: string;
    if (query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date)) {
      targetDateKey = query.date;
      fromDate = new Date(`${query.date}T00:00:00+08:00`);
      toDate = new Date(`${query.date}T23:59:59.999+08:00`);
    } else {
      const now = new Date();
      targetDateKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(fromDate || now);
    }

    // Load confirmed CareEvents with their revisions and optional guardian instruction
    const careEvents = await this.prisma.careEvent.findMany({
      where: {
        child_id: childId,
        current_revision_id: { not: null },
        ...(query.event_type ? { event_type: query.event_type } : {}),
      },
      include: {
        revisions: {
          orderBy: { revision_no: 'desc' },
        },
        guardian_instruction: true,
        attachments: { select: { id: true }, orderBy: { created_at: 'asc' } },
      },
    });

    // Resolve current revision and build initial timeline item candidates
    let items: Array<{
      event: any;
      currentRev: any;
      occurredAt: Date;
    }> = [];

    for (const ev of careEvents) {
      const currentRev =
        ev.revisions.find((r) => r.id === ev.current_revision_id) || ev.revisions[0];
      if (!currentRev) continue;

      const occurredAt = new Date(currentRev.occurred_at);

      if (fromDate && occurredAt < fromDate) continue;
      if (toDate && occurredAt > toDate) continue;

      items.push({
        event: ev,
        currentRev,
        occurredAt,
      });
    }

    // Deterministic sorting: occurred_at DESC, then event.id DESC
    items.sort((a, b) => {
      const timeDiff = b.occurredAt.getTime() - a.occurredAt.getTime();
      if (timeDiff !== 0) return timeDiff;
      return b.event.id.localeCompare(a.event.id);
    });

    // Cursor pagination (cursor encodes ISO timestamp + event id)
    if (query.cursor) {
      try {
        const decoded = JSON.parse(
          Buffer.from(query.cursor, 'base64url').toString('utf-8'),
        );
        const cursorTime = new Date(decoded.t).getTime();
        const cursorId = decoded.id;

        const cursorIndex = items.findIndex((it) => {
          const itTime = it.occurredAt.getTime();
          if (itTime < cursorTime) return true;
          if (itTime === cursorTime && it.event.id.localeCompare(cursorId) < 0) return true;
          return false;
        });

        if (cursorIndex >= 0) {
          items = items.slice(cursorIndex);
        } else {
          items = [];
        }
      } catch (cursorErr) {
        this.logger.warn(`Invalid timeline cursor: ${query.cursor}`);
      }
    }

    const hasMore = items.length > limit;
    const pageItems = items.slice(0, limit);

    let nextCursor: string | null = null;
    if (hasMore && pageItems.length > 0) {
      const lastItem = pageItems[pageItems.length - 1];
      nextCursor = Buffer.from(
        JSON.stringify({
          t: lastItem.occurredAt.toISOString(),
          id: lastItem.event.id,
        }),
      ).toString('base64url');
    }

    // Deterministic calculation of sleep duration for SLEEP_END events
    // All events chronologically sorted asc for duration pairing
    const chronologicalEvents = [...careEvents]
      .map((ev) => {
        const rev = ev.revisions.find((r) => r.id === ev.current_revision_id) || ev.revisions[0];
        return { event: ev, rev, time: rev ? new Date(rev.occurred_at).getTime() : 0 };
      })
      .filter((x) => x.rev && x.rev.action !== 'VOID')
      .sort((a, b) => a.time - b.time);

    // Map to sanitized TimelineItemDto
    const sanitizedItems: TimelineItemDto[] = pageItems.map(({ event, currentRev, occurredAt }) => {
      const payload = (currentRev.payload || {}) as Record<string, any>;
      const temporalStatus =
        payload.temporal_status === 'PLANNED' || event.event_type === 'PLANNED_PICKUP'
          ? 'PLANNED'
          : 'ACTUAL';

      const status: 'RECORDED' | 'CORRECTED' | 'VOID' =
        currentRev.action === 'VOID'
          ? 'VOID'
          : currentRev.revision_no > 1
          ? 'CORRECTED'
          : 'RECORDED';

      let durationText: string | undefined;
      if (event.event_type === 'SLEEP_END') {
        // Find preceding SLEEP_START
        const endTime = occurredAt.getTime();
        const precedingStart = [...chronologicalEvents]
          .reverse()
          .find((x) => x.event.event_type === 'SLEEP_START' && x.time < endTime);

        if (precedingStart) {
          const diffMinutes = Math.max(0, Math.round((endTime - precedingStart.time) / 60000));
          const h = Math.floor(diffMinutes / 60);
          const m = diffMinutes % 60;
          durationText = h > 0 ? `本次午睡 ${h}小時${m > 0 ? m + '分' : ''}` : `本次午睡 ${m}分鐘`;
        }
      }

      return {
        event_id: event.id,
        child_id: event.child_id,
        revision_no: currentRev.revision_no,
        event_type: event.event_type,
        temporal_status: temporalStatus,
        occurred_at: currentRev.occurred_at.toISOString(),
        payload: payload,
        status: status,
        action: currentRev.action as any,
        reason: currentRev.reason,
        supersedes_revision_id: currentRev.supersedes_revision_id,
        confirmed_by: currentRev.confirmed_by,
        confirmed_at: (currentRev.confirmed_at ? new Date(currentRev.confirmed_at) : new Date()).toISOString(),
        attendance_session_id: event.attendance_session_id,
        duration_text: durationText,
        source_type: event.source_type,
        source_message_id: event.source_message_id,
        guardian_instruction_id: event.guardian_instruction_id,
        provenance_text: formatProvenanceText(event.source_type, event.guardian_instruction),
        photos: (event.attachments || []).map((a: { id: string }) => a.id),
      };
    });

    // Check parent read status from real daily_log_views table
    let parentReadStatus: { viewed: boolean; viewed_at?: string | null } = {
      viewed: false,
      viewed_at: null,
    };

    if (targetDateKey && this.prisma.dailyLogView) {
      const careDateObj = new Date(`${targetDateKey}T00:00:00+08:00`);
      const existingView = await this.prisma.dailyLogView.findFirst({
        where: {
          child_id: childId,
          care_date: careDateObj,
        },
        orderBy: { viewed_at: 'desc' },
      });

      if (existingView) {
        parentReadStatus = {
          viewed: true,
          viewed_at: existingView.viewed_at.toISOString(),
        };
      }
    }

    return {
      items: sanitizedItems,
      next_cursor: nextCursor,
      has_more: hasMore,
      total_returned: sanitizedItems.length,
      parent_read_status: parentReadStatus,
    };
  }
}

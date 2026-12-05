import { Injectable, BadRequestException } from '@nestjs/common';
import { DailySummaryMetricsDto, CalendarDaySummaryDto } from './timeline.dto';
import { CareAccessBase } from './care-access.base';
import { splitIntervalIntoDays, extractSleepIntervals } from './timeline-helpers';

@Injectable()
export class CareSummaryService extends CareAccessBase {
  /**
   * Deterministic daily summary metrics for a given date in Asia/Taipei.
   * Zero AI generation. Pure mathematical aggregation.
   */
  async getDailySummaryMetrics(
    childId: string,
    userId: string,
    dateQuery?: string,
  ): Promise<DailySummaryMetricsDto> {
    await this.assertChildAccess(childId, userId);

    let dateStr = dateQuery;
    if (!dateStr) {
      dateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new BadRequestException('date must be in YYYY-MM-DD format');
    }

    const fromDate = new Date(`${dateStr}T00:00:00+08:00`);
    const toDate = new Date(`${dateStr}T23:59:59.999+08:00`);

    const careEvents = await this.prisma.careEvent.findMany({
      where: {
        child_id: childId,
        current_revision_id: { not: null },
      },
      include: {
        revisions: true,
      },
    });

    // Extract all confirmed events with their current revision
    const confirmedEvents = careEvents
      .map((ev) => {
        const currentRev = ev.revisions.find((r) => r.id === ev.current_revision_id);
        return {
          event: ev,
          rev: currentRev,
          occurredAt: currentRev ? new Date(currentRev.occurred_at) : new Date(0),
        };
      })
      .filter((x) => x.rev && x.rev.action !== 'VOID');

    // Calculate sleep segments using Asia/Taipei midnight splitting
    const sleepIntervals = extractSleepIntervals(confirmedEvents);
    let totalSleepMinutes = 0;
    let sleepSegments = 0;

    for (const interval of sleepIntervals) {
      const segments = splitIntervalIntoDays(interval.start, interval.end);
      for (const seg of segments) {
        if (seg.dateKey === dateStr) {
          totalSleepMinutes += seg.minutes;
          sleepSegments += 1;
        }
      }
    }

    // Filter non-sleep events for this day
    const dayItems: Array<{ event: any; rev: any; time: number }> = [];
    for (const item of confirmedEvents) {
      if (item.occurredAt >= fromDate && item.occurredAt <= toDate) {
        dayItems.push({
          event: item.event,
          rev: item.rev,
          time: item.occurredAt.getTime(),
        });
      }
    }

    dayItems.sort((a, b) => a.time - b.time);

    let totalRecords = dayItems.length;
    let feedCount = 0;
    let totalFeedAmountMl = 0;
    let diaperCount = 0;
    let bowelMovementCount = 0;
    let latestTemperature: number | null = null;
    let mealCount = 0;
    let activityCount = 0;
    let medicationCount = 0;
    let hygieneCount = 0;
    let growthCount = 0;

    for (let i = 0; i < dayItems.length; i++) {
      const { event, rev } = dayItems[i];
      const payload = (rev.payload || {}) as Record<string, any>;

      // Exclude PLANNED events from ACTUAL metrics
      const isPlanned =
        payload.temporal_status === 'PLANNED' || event.event_type === 'PLANNED_PICKUP';
      if (isPlanned) {
        continue;
      }

      switch (event.event_type) {
        case 'FEED': {
          feedCount += 1;
          const amt = payload.amount !== undefined ? payload.amount : payload.amount_ml;
          if (typeof amt === 'number' && amt > 0) {
            totalFeedAmountMl += amt;
          }
          break;
        }
        case 'DIAPER': {
          diaperCount += 1;
          break;
        }
        case 'BOWEL_MOVEMENT': {
          bowelMovementCount += 1;
          break;
        }
        case 'TEMPERATURE': {
          if (typeof payload.value_celsius === 'number') {
            latestTemperature = payload.value_celsius;
          }
          break;
        }
        case 'MEAL': {
          mealCount += 1;
          break;
        }
        case 'ACTIVITY': {
          activityCount += 1;
          break;
        }
        case 'MEDICATION': {
          medicationCount += 1;
          break;
        }
        case 'HYGIENE': {
          hygieneCount += 1;
          break;
        }
        case 'GROWTH_MEASUREMENT': {
          growthCount += 1;
          break;
        }
      }
    }

    const hours = Math.floor(totalSleepMinutes / 60);
    const mins = totalSleepMinutes % 60;
    const sleepDurationText =
      hours > 0 ? `${hours}h${mins > 0 ? mins + 'm' : ''}` : `${mins}m`;

    return {
      date: dateStr,
      total_records: totalRecords,
      feed_count: feedCount,
      total_feed_amount_ml: totalFeedAmountMl,
      sleep_segments: sleepSegments,
      total_sleep_minutes: totalSleepMinutes,
      sleep_duration_text: sleepDurationText,
      diaper_count: diaperCount,
      bowel_movement_count: bowelMovementCount,
      latest_temperature: latestTemperature,
      meal_count: mealCount,
      activity_count: activityCount,
      medication_count: medicationCount,
      hygiene_count: hygieneCount,
      growth_count: growthCount,
    };
  }
  /**
   * Retrieves month calendar summary for a child.
   * Aggregates event counts, planned pickup flags, pending handoffs per day, and breakdown.
   */
  async getMonthSummary(
    childId: string,
    userId: string,
    monthQuery?: string,
  ): Promise<Record<string, CalendarDaySummaryDto>> {
    await this.assertChildAccess(childId, userId);

    let month = monthQuery;
    if (!month) {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
      }).format(new Date()).split('-');
      month = `${parts[0]}-${parts[1]}`;
    }

    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new BadRequestException('month must be in YYYY-MM format');
    }

    const [yearStr, monthStr] = month.split('-');
    const year = parseInt(yearStr, 10);
    const monthNum = parseInt(monthStr, 10);
    if (isNaN(year) || isNaN(monthNum) || monthNum < 1 || monthNum > 12) {
      throw new BadRequestException('Invalid month specified');
    }

    const nextYear = monthNum === 12 ? year + 1 : year;
    const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
    const nextMonthStr = String(nextMonth).padStart(2, '0');

    const fromDate = new Date(`${yearStr}-${monthStr}-01T00:00:00+08:00`);
    const toDate = new Date(`${nextYear}-${nextMonthStr}-01T00:00:00+08:00`);

    const careEvents = await this.prisma.careEvent.findMany({
      where: {
        child_id: childId,
        current_revision_id: { not: null },
      },
      select: {
        id: true,
        event_type: true,
        current_revision_id: true,
        revisions: {
          select: {
            id: true,
            occurred_at: true,
            action: true,
          },
        },
      },
    });

    const summaryMap: Record<string, CalendarDaySummaryDto> = {};

    for (const ev of careEvents) {
      const currentRev = ev.revisions.find((r) => r.id === ev.current_revision_id);
      if (!currentRev) continue;
      if (currentRev.action === 'VOID') continue;

      const occurredAt = new Date(currentRev.occurred_at);
      if (occurredAt < fromDate || occurredAt >= toDate) continue;

      const dateKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(occurredAt);

      if (!summaryMap[dateKey]) {
        summaryMap[dateKey] = {
          confirmed_count: 0,
          has_planned_pickup: false,
          pending_handoff_count: 0,
          breakdown: {
            feed: 0,
            sleep: 0,
            other: 0,
          },
        };
      }

      summaryMap[dateKey].confirmed_count += 1;
      if (ev.event_type === 'PLANNED_PICKUP') {
        summaryMap[dateKey].has_planned_pickup = true;
      }

      if (ev.event_type === 'FEED') {
        summaryMap[dateKey].breakdown.feed += 1;
      } else if (ev.event_type === 'SLEEP_START' || ev.event_type === 'SLEEP_END') {
        summaryMap[dateKey].breakdown.sleep += 1;
      } else {
        summaryMap[dateKey].breakdown.other += 1;
      }
    }

    return summaryMap;
  }
}

import { Injectable, BadRequestException } from '@nestjs/common';
import { GrowthReportsDto } from './timeline.dto';
import { CareAccessBase } from './care-access.base';
import { dayFacts } from '../wellbeing/day-facts';
import { splitIntervalIntoDays, extractSleepIntervals } from './timeline-helpers';

@Injectable()
export class CareReportsService extends CareAccessBase {
  /**
   * Deterministic growth reports and monthly analytics.
   * Strictly NO percentiles, NO peer comparisons, NO AI evaluations.
   */
  async getReportsData(
    childId: string,
    userId: string,
    monthQuery?: string,
  ): Promise<GrowthReportsDto> {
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
    const nextYear = monthNum === 12 ? year + 1 : year;
    const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
    const nextMonthStr = String(nextMonth).padStart(2, '0');

    const fromDate = new Date(`${yearStr}-${monthStr}-01T00:00:00+08:00`);
    const toDate = new Date(`${nextYear}-${nextMonthStr}-01T00:00:00+08:00`);

    const allEvents = await this.prisma.careEvent.findMany({
      where: {
        child_id: childId,
        current_revision_id: { not: null },
      },
      include: {
        revisions: true,
      },
    });

    const confirmedEvents = allEvents
      .map((ev) => {
        const currentRev = ev.revisions.find((r) => r.id === ev.current_revision_id);
        return {
          event: ev,
          rev: currentRev,
          occurredAt: currentRev ? new Date(currentRev.occurred_at) : new Date(0),
        };
      })
      .filter((x) => x.rev && x.rev.action !== 'VOID');

    // Sleep analytics: split across Asia/Taipei midnight boundaries
    const sleepIntervals = extractSleepIntervals(confirmedEvents);
    let totalNapMinutes = 0;
    let totalNapCount = 0;
    const dailySleepMap: Record<string, number> = {};

    for (const interval of sleepIntervals) {
      const segments = splitIntervalIntoDays(interval.start, interval.end);
      for (const seg of segments) {
        if (seg.dateKey.startsWith(month)) {
          dailySleepMap[seg.dateKey] = (dailySleepMap[seg.dateKey] || 0) + seg.minutes;
          totalNapMinutes += seg.minutes;
          totalNapCount += 1;
        }
      }
    }

    const monthItems: Array<{ event: any; rev: any; dateKey: string; time: number }> = [];
    const growthMeasurements: GrowthReportsDto['growth_measurements'] = [];
    const distinctAttendanceDays = new Set<string>();

    let milkTotalCount = 0;
    let milkTotalVolumeMl = 0;
    const dailyMilkMap: Record<string, number> = {};

    for (const item of confirmedEvents) {
      const { event: ev, rev: currentRev, occurredAt } = item;
      const payload = (currentRev.payload || {}) as Record<string, any>;

      // Growth measurements across all time
      if (ev.event_type === 'GROWTH_MEASUREMENT') {
        const dKey = new Intl.DateTimeFormat('zh-TW', {
          timeZone: 'Asia/Taipei',
          month: 'numeric',
          day: 'numeric',
        }).format(occurredAt);
        growthMeasurements.push({
          date: dKey,
          occurred_at: currentRev.occurred_at.toISOString(),
          height_cm: payload.height_cm,
          weight_kg: payload.weight_kg,
          head_circumference_cm: payload.head_circumference_cm,
          note: payload.note,
        });
      }

      // Inside target month
      if (occurredAt >= fromDate && occurredAt < toDate) {
        const dateKey = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Taipei',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(occurredAt);

        distinctAttendanceDays.add(dateKey);
        monthItems.push({
          event: ev,
          rev: currentRev,
          dateKey,
          time: occurredAt.getTime(),
        });

        // Exclude PLANNED events from actual counts/volumes
        const isPlanned =
          payload.temporal_status === 'PLANNED' || ev.event_type === 'PLANNED_PICKUP';
        if (!isPlanned && ev.event_type === 'FEED') {
          milkTotalCount += 1;
          const amt = payload.amount !== undefined ? payload.amount : payload.amount_ml;
          if (typeof amt === 'number' && amt > 0) {
            milkTotalVolumeMl += amt;
            dailyMilkMap[dateKey] = (dailyMilkMap[dateKey] || 0) + amt;
          }
        }
      }
    }

    const napAverageMinutes =
      totalNapCount > 0 ? Math.round(totalNapMinutes / totalNapCount) : 0;

    const milkTrend = Object.keys(dailyMilkMap).sort().map((d) => ({
      date: d,
      label: d.slice(5),
      total_ml: dailyMilkMap[d],
    }));

    const sleepTrend = Object.keys(dailySleepMap).sort().map((d) => {
      const mins = dailySleepMap[d];
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return {
        date: d,
        total_minutes: mins,
        hours_text: h > 0 ? `${h}h${m > 0 ? m + 'm' : ''}` : `${m}m`,
      };
    });

    const diaperTrend = dayFacts(monthItems.map((x) => ({ id: x.event.id, type: x.event.event_type, at: x.rev.occurred_at, payload: x.rev.payload || {} })))
      .filter((d) => d.diapers || d.bowels).map((d) => ({ date: d.date, diapers: d.diapers, bowels: d.bowels }));

    growthMeasurements.sort(
      (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime(),
    );

    return {
      month,
      attendance_days: distinctAttendanceDays.size,
      total_records: monthItems.length,
      milk_total_count: milkTotalCount,
      milk_total_volume_ml: milkTotalVolumeMl,
      nap_average_minutes: napAverageMinutes,
      milk_trend: milkTrend,
      sleep_trend: sleepTrend,
      diaper_trend: diaperTrend,
      growth_measurements: growthMeasurements,
    };
  }
}

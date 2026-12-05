import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CareAccessBase } from './care-access.base';
import { TimelineQueryService } from './timeline-query.service';
import { ManualEventService } from './manual-event.service';
import { GuardianInteractionService } from './guardian-interaction.service';
import { CareSummaryService } from './care-summary.service';
import { CareReportsService } from './care-reports.service';
import { EventCorrectionService } from './event-correction.service';

export { formatProvenanceText, splitIntervalIntoDays, extractSleepIntervals } from './timeline-helpers';

/**
 * Entry point for the care timeline domain. Each concern lives in its own service:
 * timeline query, manual entry, guardian interaction, summaries, reports and corrections.
 * Callers keep one dependency; the work is delegated.
 */
@Injectable()
export class TimelineService extends CareAccessBase {
  private readonly timelineQueryService: TimelineQueryService;
  private readonly manualEventService: ManualEventService;
  private readonly guardianInteractionService: GuardianInteractionService;
  private readonly careSummaryService: CareSummaryService;
  private readonly careReportsService: CareReportsService;
  private readonly eventCorrectionService: EventCorrectionService;

  constructor(prisma: PrismaService) {
    super(prisma);
    this.timelineQueryService = new TimelineQueryService(prisma);
    this.manualEventService = new ManualEventService(prisma);
    this.guardianInteractionService = new GuardianInteractionService(prisma);
    this.careSummaryService = new CareSummaryService(prisma);
    this.careReportsService = new CareReportsService(prisma);
    this.eventCorrectionService = new EventCorrectionService(prisma);
  }

  getTimeline(...args: Parameters<TimelineQueryService['getTimeline']>): ReturnType<TimelineQueryService['getTimeline']> {
    return this.timelineQueryService.getTimeline(...args);
  }

  createManualEvent(...args: Parameters<ManualEventService['createManualEvent']>): ReturnType<ManualEventService['createManualEvent']> {
    return this.manualEventService.createManualEvent(...args);
  }

  recordDailyLogView(...args: Parameters<GuardianInteractionService['recordDailyLogView']>): ReturnType<GuardianInteractionService['recordDailyLogView']> {
    return this.guardianInteractionService.recordDailyLogView(...args);
  }

  createGuardianInstruction(...args: Parameters<GuardianInteractionService['createGuardianInstruction']>): ReturnType<GuardianInteractionService['createGuardianInstruction']> {
    return this.guardianInteractionService.createGuardianInstruction(...args);
  }

  revokeGuardianInstruction(...args: Parameters<GuardianInteractionService['revokeGuardianInstruction']>): ReturnType<GuardianInteractionService['revokeGuardianInstruction']> {
    return this.guardianInteractionService.revokeGuardianInstruction(...args);
  }

  getGuardianInstructions(...args: Parameters<GuardianInteractionService['getGuardianInstructions']>): ReturnType<GuardianInteractionService['getGuardianInstructions']> {
    return this.guardianInteractionService.getGuardianInstructions(...args);
  }

  getDailySummaryMetrics(...args: Parameters<CareSummaryService['getDailySummaryMetrics']>): ReturnType<CareSummaryService['getDailySummaryMetrics']> {
    return this.careSummaryService.getDailySummaryMetrics(...args);
  }

  getMonthSummary(...args: Parameters<CareSummaryService['getMonthSummary']>): ReturnType<CareSummaryService['getMonthSummary']> {
    return this.careSummaryService.getMonthSummary(...args);
  }

  getReportsData(...args: Parameters<CareReportsService['getReportsData']>): ReturnType<CareReportsService['getReportsData']> {
    return this.careReportsService.getReportsData(...args);
  }

  getEventHistory(...args: Parameters<EventCorrectionService['getEventHistory']>): ReturnType<EventCorrectionService['getEventHistory']> {
    return this.eventCorrectionService.getEventHistory(...args);
  }

  createCorrection(...args: Parameters<EventCorrectionService['createCorrection']>): ReturnType<EventCorrectionService['createCorrection']> {
    return this.eventCorrectionService.createCorrection(...args);
  }
}

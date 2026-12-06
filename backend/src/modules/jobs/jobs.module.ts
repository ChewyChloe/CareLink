import { Module, forwardRef } from '@nestjs/common';
import { ExtractionWorker } from './extraction.worker';
import { SupplyReminderWorker } from './supply-reminder.worker';
import { ArrangementNoticeWorker } from './arrangement-notice.worker';
import { DailySummaryWorker } from './daily-summary.worker';
import { RichMenuLinkWorker } from './rich-menu-link.worker';
import { TranscriptionWorker } from './transcription.worker';
import { EventNoticeWorker } from './event-notice.worker';
import { AiModule } from '../ai/ai.module';
import { LineModule } from '../line/line.module';
import { HandoffModule } from '../handoff/handoff.module';

@Module({
  imports: [AiModule, forwardRef(() => LineModule), forwardRef(() => HandoffModule)],
  providers: [ExtractionWorker, SupplyReminderWorker, ArrangementNoticeWorker, DailySummaryWorker, RichMenuLinkWorker, TranscriptionWorker, EventNoticeWorker],
  exports: [ExtractionWorker, SupplyReminderWorker, ArrangementNoticeWorker, DailySummaryWorker, RichMenuLinkWorker, TranscriptionWorker, EventNoticeWorker],
})
export class JobsModule {}

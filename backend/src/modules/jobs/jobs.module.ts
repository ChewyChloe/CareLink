import { ArrangementsModule } from '../arrangements/arrangements.module';
import { Module, forwardRef } from '@nestjs/common';
import { ExtractionWorker } from './extraction.worker';
import { SupplyReminderWorker } from './supply-reminder.worker';
import { ArrangementNoticeWorker } from './arrangement-notice.worker';
import { BillNoticeWorker } from './bill-notice.worker';
import { DailySummaryWorker } from './daily-summary.worker';
import { RichMenuLinkWorker } from './rich-menu-link.worker';
import { MessagePurgeWorker } from './message-purge.worker';
import { TranscriptionWorker } from './transcription.worker';
import { EventNoticeWorker } from './event-notice.worker';
import { CareReminderWorker } from './care-reminder.worker';
import { WellbeingWorker } from './wellbeing.worker';
import { ComplianceWorker } from './compliance.worker';
import { ComplianceModule } from '../compliance/compliance.module';
import { WellbeingModule } from '../wellbeing/wellbeing.module';
import { AiModule } from '../ai/ai.module';
import { LineModule } from '../line/line.module';
import { HandoffModule } from '../handoff/handoff.module';
import { CareModule } from '../care/care.module';
import { CalendarModule } from '../calendar/calendar.module';
import { PickupModule } from '../pickup/pickup.module';
import { SettingsCommandsModule } from '../settings-commands/settings-commands.module';

@Module({
  imports: [AiModule, WellbeingModule, ComplianceModule, CareModule, CalendarModule, PickupModule, ArrangementsModule, SettingsCommandsModule, forwardRef(() => LineModule), forwardRef(() => HandoffModule)],
  providers: [ExtractionWorker, SupplyReminderWorker, ArrangementNoticeWorker, DailySummaryWorker, RichMenuLinkWorker, TranscriptionWorker, EventNoticeWorker, CareReminderWorker, BillNoticeWorker, MessagePurgeWorker, WellbeingWorker, ComplianceWorker],
  exports: [ExtractionWorker, SupplyReminderWorker, ArrangementNoticeWorker, DailySummaryWorker, RichMenuLinkWorker, TranscriptionWorker, EventNoticeWorker, CareReminderWorker, BillNoticeWorker, MessagePurgeWorker, WellbeingWorker, ComplianceWorker],
})
export class JobsModule {}

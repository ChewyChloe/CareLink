import { Module } from '@nestjs/common';
import { RelationshipsModule } from '../relationships/relationships.module';
import { CalendarModule } from '../calendar/calendar.module';
import { BillsModule } from '../bills/bills.module';
import { SettingsCommandService } from './settings-command.service';

@Module({
  imports: [RelationshipsModule, CalendarModule, BillsModule],
  providers: [SettingsCommandService],
  exports: [SettingsCommandService],
})
export class SettingsCommandsModule {}

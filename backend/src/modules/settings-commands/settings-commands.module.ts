import { Module } from '@nestjs/common';
import { RelationshipsModule } from '../relationships/relationships.module';
import { CalendarModule } from '../calendar/calendar.module';
import { BillsModule } from '../bills/bills.module';
import { SettingsCommandService } from './settings-command.service';
import { NoticeSettingsController } from './notice-settings.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule, RelationshipsModule, CalendarModule, BillsModule],
  controllers: [NoticeSettingsController],
  providers: [SettingsCommandService],
  exports: [SettingsCommandService],
})
export class SettingsCommandsModule {}

import { Module } from '@nestjs/common';
import { RelationshipsModule } from '../relationships/relationships.module';
import { CalendarModule } from '../calendar/calendar.module';
import { BillsModule } from '../bills/bills.module';
import { SettingsCommandService } from './settings-command.service';
import { LineActionsService } from './line-actions.service';
import { CareModule } from '../care/care.module';
import { ArrangementsModule } from '../arrangements/arrangements.module';
import { LineGroupsModule } from '../line-groups/line-groups.module';
import { PhotosModule } from '../photos/photos.module';
import { NoticeSettingsController } from './notice-settings.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule, RelationshipsModule, CalendarModule, BillsModule, CareModule, ArrangementsModule, LineGroupsModule, PhotosModule],
  controllers: [NoticeSettingsController],
  providers: [SettingsCommandService, LineActionsService],
  exports: [SettingsCommandService, LineActionsService],
})
export class SettingsCommandsModule {}

import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CalendarModule } from '../calendar/calendar.module';
import { PhotosModule } from '../photos/photos.module';
import { WellbeingModule } from '../wellbeing/wellbeing.module';
import { LedgerService } from './ledger.service';
import { VisitPackController } from './visit-pack.controller';
import { VisitPackService } from './visit-pack.service';

@Module({
  imports: [AuthModule, CalendarModule, PhotosModule, WellbeingModule],
  controllers: [VisitPackController],
  providers: [LedgerService, VisitPackService],
})
export class VisitPackModule {}

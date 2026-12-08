import { Module } from '@nestjs/common';
import { CareModule } from '../care/care.module';
import { BillsModule } from '../bills/bills.module';
import { CalendarModule } from '../calendar/calendar.module';
import { PickupService } from './pickup.service';

@Module({
  imports: [CareModule, BillsModule, CalendarModule],
  providers: [PickupService],
  exports: [PickupService],
})
export class PickupModule {}

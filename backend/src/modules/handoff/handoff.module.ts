import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CalendarModule } from '../calendar/calendar.module';
import { SupplyReminderService } from './supply-reminder.service';
import { SupplyReminderController } from './supply-reminder.controller';
import { SupplyForecastService } from './supply-forecast.service';
import { SupplyForecastController } from './supply-forecast.controller';
import { CommerceLinkResolver } from './commerce-link.resolver';
import { StaticCommerceProvider } from './commerce/static-commerce.provider';

@Module({
  imports: [AuthModule, CalendarModule],
  controllers: [SupplyReminderController, SupplyForecastController],
  providers: [SupplyReminderService, SupplyForecastService, CommerceLinkResolver, StaticCommerceProvider],
  exports: [SupplyReminderService, SupplyForecastService, CommerceLinkResolver, StaticCommerceProvider],
})
export class HandoffModule {}

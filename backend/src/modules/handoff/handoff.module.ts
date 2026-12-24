import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CalendarModule } from '../calendar/calendar.module';
import { SupplyReminderService } from './supply-reminder.service';
import { SupplyReminderController } from './supply-reminder.controller';
import { SupplyForecastService } from './supply-forecast.service';
import { SupplyForecastController } from './supply-forecast.controller';
import { CommerceLinkResolver } from './commerce-link.resolver';
import { ShopLinksProvider } from './commerce/shop-links';

@Module({
  imports: [AuthModule, CalendarModule],
  controllers: [SupplyReminderController, SupplyForecastController],
  providers: [SupplyReminderService, SupplyForecastService, CommerceLinkResolver, ShopLinksProvider],
  exports: [SupplyReminderService, SupplyForecastService, CommerceLinkResolver, ShopLinksProvider],
})
export class HandoffModule {}

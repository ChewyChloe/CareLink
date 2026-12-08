import { IsInt, Max, Min } from 'class-validator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SupplyForecastService } from './supply-forecast.service';

export class DiaperCountBody {
  @IsInt() @Min(0) @Max(1000)
  count: number;
}

@Controller()
@UseGuards(AuthGuard)
export class SupplyForecastController {
  constructor(private readonly forecasts: SupplyForecastService) {}

  @Get('children/:childId/diaper-forecast')
  forecast(@CurrentUser() u: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string) {
    return this.forecasts.forecast(u.id, childId);
  }

  @Put('children/:childId/diaper-count')
  count(@CurrentUser() u: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string, @Body() b: DiaperCountBody) {
    return this.forecasts.setCount(u.id, childId, b.count);
  }
}

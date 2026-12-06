import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CalendarService } from './calendar.service';

export class CityDto { @IsString() @MaxLength(10) city!: string }
export class OverrideDto {
  @ValidateIf((o) => o.isHoliday !== null) @IsBoolean() isHoliday!: boolean | null;
  @IsOptional() @IsString() @MaxLength(40) note?: string;
}

@Controller('calendar')
@UseGuards(AuthGuard, CsrfOriginGuard)
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  /** GET /api/calendar/settings — the caregiver's city and the list to choose from. */
  @Get('settings')
  settings(@CurrentUser() user: AuthenticatedUser) { return this.calendar.settings(user.id); }

  /** PUT /api/calendar/city */
  @Put('city')
  setCity(@CurrentUser() user: AuthenticatedUser, @Body() body: CityDto) { return this.calendar.setCity(user.id, body.city); }

  /**
   * GET /api/calendar/days?from=&to=&child_id= — days off as the caregiver sees them; with child_id,
   * as that child's caregiver sees them (what parents are billed by).
   */
  @Get('days')
  async days(@CurrentUser() user: AuthenticatedUser, @Query('from') from: string, @Query('to') to: string, @Query('child_id') childId?: string) {
    if (childId) await this.calendar.assertCanSee(user.id, childId);
    const caregiver = childId ? await this.calendar.caregiverOf(childId) : user.id;
    return this.calendar.days(caregiver, from, to);
  }

  /** PUT /api/calendar/overrides/:date — { isHoliday: true | false | null } */
  @Put('overrides/:date')
  setOverride(@CurrentUser() user: AuthenticatedUser, @Param('date') date: string, @Body() body: OverrideDto) {
    return this.calendar.setOverride(user.id, date, body.isHoliday ?? null, body.note);
  }
}

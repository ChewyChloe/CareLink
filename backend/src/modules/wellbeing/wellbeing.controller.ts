import { ArrayMaxSize, ArrayNotEmpty, IsIn, IsInt, IsISO8601, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MedicationService } from './medication.service';
import { WellbeingService } from './wellbeing.service';

export class FoodMarkBody {
  @IsString() @MinLength(1) @MaxLength(20) food: string;
  @IsOptional() @IsIn(['OK', 'WATCH', 'AVOID', null]) status: 'OK' | 'WATCH' | 'AVOID' | null;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
export class DevAnswerBody {
  @IsInt() stage: number;
  @IsString() @MaxLength(40) question: string;
  @IsIn(['YES', 'NOT_YET', 'UNSURE']) answer: string;
}
export class MedicationBody {
  @IsString() @MinLength(1) @MaxLength(60) medicine_name: string;
  @IsString() @MinLength(1) @MaxLength(60) dosage_text: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @ArrayNotEmpty() @ArrayMaxSize(12) @IsISO8601({}, { each: true }) due_at: string[];
}
export class SkipBody { @IsOptional() @IsString() @MaxLength(200) reason?: string }

@Controller()
@UseGuards(AuthGuard)
export class WellbeingController {
  constructor(private readonly wellbeing: WellbeingService, private readonly medication: MedicationService) {}

  @Get('children/:id/trends')
  trends(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.wellbeing.trendsFor(u.id, id); }

  @Get('children/:id/foods')
  foods(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.wellbeing.foods(u.id, id); }

  @Put('children/:id/foods')
  mark(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: FoodMarkBody) { return this.wellbeing.markFood(u.id, id, b.food, b.status ?? null, b.note); }

  @Get('children/:id/development')
  development(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.wellbeing.development(u.id, id); }

  @Put('children/:id/development')
  async answer(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: DevAnswerBody) {
    await this.wellbeing.answerDev(u.id, id, b.stage, b.question, b.answer);
    return this.wellbeing.development(u.id, id);
  }

  @Get('children/:id/medication-orders')
  orders(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.medication.list(u.id, id); }

  @Post('children/:id/medication-orders')
  create(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: MedicationBody) { return this.medication.create(u.id, id, b); }

  @Post('medication-orders/:id/cancel')
  cancel(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.medication.cancel(u.id, id); }

  @Post('medication-orders/:id/seen')
  seen(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.medication.seen(u.id, id); }

  @Post('medication-orders/:id/given')
  given(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.medication.given(u.id, id); }

  @Post('medication-orders/:id/skip')
  skip(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Body() b: SkipBody) { return this.medication.skip(u.id, id, b.reason); }
}

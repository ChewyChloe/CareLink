import { IsIn, IsISO8601, IsNotEmpty, IsObject, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/*
 * The global ValidationPipe runs with whitelist + forbidNonWhitelisted, so every
 * body property needs a class-validator decorator or the request is rejected.
 */
export class CreateManualEventDto {
  @IsString() @IsNotEmpty() @MaxLength(40)
  event_type!: string;
  @IsISO8601()
  occurred_at!: string;
  @IsObject()
  payload!: Record<string, any>;
  @IsOptional() @IsIn(['ACTUAL', 'PLANNED'])
  temporal_status?: 'ACTUAL' | 'PLANNED';
  @IsOptional() @IsString()
  guardian_instruction_id?: string;
}

export class RecordDailyLogViewDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  care_date!: string; // YYYY-MM-DD
}

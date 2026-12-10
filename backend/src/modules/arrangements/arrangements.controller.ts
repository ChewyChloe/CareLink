import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateIf } from 'class-validator';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ArrangementsService } from './arrangements.service';
import { ARRANGEMENT_KINDS } from './arrangement-text';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';

export class CreateArrangementBody {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  care_date: string;
  @IsIn(ARRANGEMENT_KINDS as unknown as string[])
  kind: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  start_time?: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  end_time?: string;
  @IsOptional() @IsString() @MaxLength(200)
  note?: string;
}

export class RespondArrangementBody {
  @IsIn(['ACCEPT', 'DECLINE'])
  decision: 'ACCEPT' | 'DECLINE';
  @IsOptional() @IsString() @MaxLength(200)
  note?: string;
  @IsOptional() @IsInt() @Min(1)
  lock_version?: number;
}

export class ChangeArrangementBody {
  @IsOptional() @ValidateIf((o) => o.start_time !== null) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  start_time?: string | null;
  @IsOptional() @ValidateIf((o) => o.end_time !== null) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  end_time?: string | null;
  @IsOptional() @ValidateIf((o) => o.note !== null) @IsString() @MaxLength(200)
  note?: string | null;
  @IsOptional() @IsInt() @Min(1)
  lock_version?: number;
}

@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class ArrangementsController {
  constructor(private readonly service: ArrangementsService) {}

  @Get('children/:childId/arrangements')
  list(@CurrentUser() user: AuthenticatedUser, @Param('childId') childId: string, @Query('from') from?: string) {
    return this.service.list(user.id, childId, from);
  }

  @Post('children/:childId/arrangements')
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentUser() user: AuthenticatedUser, @Param('childId') childId: string, @Body() body: CreateArrangementBody) {
    return this.service.create(user.id, childId, body);
  }

  @Post('arrangements/:id/respond')
  @HttpCode(HttpStatus.OK)
  respond(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: RespondArrangementBody) {
    return this.service.respond(user.id, id, body.decision, body.note, body.lock_version);
  }

  @Post('arrangements/:id/change')
  @HttpCode(HttpStatus.OK)
  change(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: ChangeArrangementBody) {
    const { lock_version, ...input } = body;
    return this.service.change(user.id, id, input, lock_version);
  }

  @Post('arrangements/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.service.cancel(user.id, id);
  }
}

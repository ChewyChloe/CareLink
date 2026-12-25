import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { ComplianceService } from './compliance.service';

export class DocumentBody {
  @IsOptional() @IsString() @MaxLength(10) due_date?: string | null;
  @IsOptional() @IsString() @MaxLength(10) last_date?: string | null;
  @IsOptional() @IsInt() hours?: number | null;
}
export class TaskBody { @IsIn(['DONE', 'SKIPPED', 'OPEN']) state: 'DONE' | 'SKIPPED' | 'OPEN'; }

@Controller('compliance')
@UseGuards(AuthGuard, CsrfOriginGuard)
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get()
  overview(@CurrentUser() u: AuthenticatedUser) { return this.compliance.overview(u.id); }

  @Put('documents/:kind')
  setDocument(@CurrentUser() u: AuthenticatedUser, @Param('kind') kind: string, @Body() b: DocumentBody) { return this.compliance.setDocument(u.id, kind, b); }

  @Put('tasks/:taskId')
  setTask(@CurrentUser() u: AuthenticatedUser, @Param('taskId') taskId: string, @Body() b: TaskBody) { return this.compliance.setTask(u.id, taskId, b.state); }
}

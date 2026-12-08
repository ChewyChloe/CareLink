import { Body, Controller, Get, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, IsString, MaxLength } from 'class-validator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SettingsCommandService } from './settings-command.service';

export class NoticeKindDto {
  @IsString() @MaxLength(40) key!: string;
  @IsBoolean() on!: boolean;
}

/** Which records of a child are sent to the other side at once; the rest wait for the daily summary. */
@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class NoticeSettingsController {
  constructor(private readonly settings: SettingsCommandService) {}

  /** GET /api/children/:childId/notice-settings */
  @Get('children/:childId/notice-settings')
  get(@CurrentUser() user: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string) {
    return this.settings.noticeSettings(user.id, childId);
  }

  /** PUT /api/children/:childId/notice-settings — { key: 'FEED', on: true } */
  @Put('children/:childId/notice-settings')
  set(@CurrentUser() user: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string, @Body() body: NoticeKindDto) {
    return this.settings.setNoticeKind(user.id, childId, body.key, body.on);
  }
}

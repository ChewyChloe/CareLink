import { Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { PrivacyService } from './privacy.service';

@Controller()
@UseGuards(AuthGuard)
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get(['privacy', 'api/privacy'])
  summary(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.summary(user.id);
  }

  @Post(['privacy/agree', 'api/privacy/agree'])
  @UseGuards(CsrfOriginGuard)
  @HttpCode(HttpStatus.OK)
  agree(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.agree(user.id);
  }

  @Post(['children/:childId/consent/withdraw', 'api/children/:childId/consent/withdraw'])
  @UseGuards(CsrfOriginGuard)
  @HttpCode(HttpStatus.OK)
  withdraw(@CurrentUser() user: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string) {
    return this.privacy.withdrawChildConsent(user.id, childId);
  }

  @Post(['children/:childId/restore', 'api/children/:childId/restore'])
  @UseGuards(CsrfOriginGuard)
  @HttpCode(HttpStatus.OK)
  restore(@CurrentUser() user: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string) {
    return this.privacy.restoreChild(user.id, childId);
  }

  @Delete(['children/:childId', 'api/children/:childId'])
  @UseGuards(CsrfOriginGuard)
  @HttpCode(HttpStatus.OK)
  deleteChild(@CurrentUser() user: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string) {
    return this.privacy.deleteChild(user.id, childId);
  }

  @Delete(['me', 'api/me'])
  @UseGuards(CsrfOriginGuard)
  @HttpCode(HttpStatus.OK)
  deleteAccount(@CurrentUser() user: AuthenticatedUser) {
    return this.privacy.deleteAccount(user.id);
  }
}

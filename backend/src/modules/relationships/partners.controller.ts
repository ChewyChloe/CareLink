import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { PartnersService } from './partners.service';

/** Two caregivers who work together and share all their children. */
@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Get(['partners', 'api/partners'])
  status(@CurrentUser() user: AuthenticatedUser) { return this.partners.status(user.id); }

  @Post(['partners/invite', 'api/partners/invite'])
  @HttpCode(HttpStatus.CREATED)
  invite(@CurrentUser() user: AuthenticatedUser) { return this.partners.invite(user.id); }

  @Get(['partners/invite/:token', 'api/partners/invite/:token'])
  peek(@CurrentUser() user: AuthenticatedUser, @Param('token') token: string) { return this.partners.peek(user.id, token); }

  @Post(['partners/invite/:token/accept', 'api/partners/invite/:token/accept'])
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() user: AuthenticatedUser, @Param('token') token: string) { return this.partners.accept(user.id, token); }

  @Post(['partners/:id/confirm', 'api/partners/:id/confirm'])
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.partners.confirm(user.id, id); }

  @Post(['partners/:id/cancel', 'api/partners/:id/cancel'])
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.partners.cancelInvite(user.id, id); }

  @Post(['partners/:id/end', 'api/partners/:id/end'])
  @HttpCode(HttpStatus.OK)
  end(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.partners.end(user.id, id); }
}

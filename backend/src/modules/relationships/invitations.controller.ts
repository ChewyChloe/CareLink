import { IsBoolean, IsOptional } from 'class-validator';
import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import { InvitationsService, CreateInvitationDto } from './invitations.service';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';

export class AcceptInvitationDto {
  @IsOptional() @IsBoolean()
  consent?: boolean;
}

@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get(['invitations/:token', 'api/invitations/:token'])
  getInvitation(@CurrentUser() user: AuthenticatedUser, @Param('token') token: string) { return this.invitationsService.getInvitation(user.id, token); }
  @Get(['children/:childId/invitations', 'api/children/:childId/invitations'])
  listInvitations(@CurrentUser() user: AuthenticatedUser, @Param('childId') childId: string) { return this.invitationsService.listInvitations(user.id, childId); }
  @Post(['invitations', 'api/invitations'])
  @HttpCode(HttpStatus.CREATED)
  async createInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.invitationsService.createInvitation(user.id, dto);
  }

  @Post(['invitations/:token/accept', 'api/invitations/:token/accept'])
  @HttpCode(HttpStatus.OK)
  async acceptInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('token') token: string,
    @Body() body: AcceptInvitationDto,
  ) {
    return this.invitationsService.acceptInvitation(user.id, token, body?.consent === true);
  }

  @Post(['invitations/:id/cancel', 'api/invitations/:id/cancel'])
  @HttpCode(HttpStatus.OK)
  cancelInvitation(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.invitationsService.cancelInvitation(user.id, id);
  }

  @Get(['children/:childId/parents', 'api/children/:childId/parents'])
  listParents(@CurrentUser() user: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string) {
    return this.invitationsService.listParents(user.id, childId);
  }

  @Post(['children/:childId/parents/:grantId/remove', 'api/children/:childId/parents/:grantId/remove'])
  @HttpCode(HttpStatus.OK)
  removeParent(@CurrentUser() user: AuthenticatedUser, @Param('childId', ParseUUIDPipe) childId: string, @Param('grantId', ParseUUIDPipe) grantId: string) {
    return this.invitationsService.removeParent(user.id, childId, grantId);
  }

  @Post(['invitations/:id/activate', 'api/invitations/:id/activate'])
  @HttpCode(HttpStatus.OK)
  async activateInvitation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') invitationId: string,
  ) {
    return this.invitationsService.activateInvitation(user.id, invitationId);
  }
}

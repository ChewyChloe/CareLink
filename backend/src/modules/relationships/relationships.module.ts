import { Module } from '@nestjs/common';
import { ChildrenController } from './children.controller';
import { ChildrenService } from './children.service';
import { InvitationsController } from './invitations.controller';
import { InvitationsService } from './invitations.service';
import { AccessGrantGuard } from './guards/access-grant.guard';
import { PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [ChildrenController, InvitationsController, PartnersController],
  providers: [ChildrenService, InvitationsService, PartnersService, AccessGrantGuard],
  exports: [ChildrenService, InvitationsService, PartnersService, AccessGrantGuard],
})
export class RelationshipsModule {}

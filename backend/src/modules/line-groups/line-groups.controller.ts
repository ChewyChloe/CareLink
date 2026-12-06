import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { LineGroupsService } from './line-groups.service';

export class LinkCodeDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @IsUUID('all', { each: true })
  childIds!: string[];
}

@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class LineGroupsController {
  constructor(private readonly groups: LineGroupsService) {}

  /** POST /api/line-groups/link-codes — a code to post in the LINE group (caregiver only). */
  @Post('line-groups/link-codes')
  @HttpCode(HttpStatus.CREATED)
  createCode(@CurrentUser() user: AuthenticatedUser, @Body() body: LinkCodeDto) {
    return this.groups.createCode(user.id, body.childIds);
  }

  /** GET /api/children/:childId/line-group */
  @Get('children/:childId/line-group')
  status(@CurrentUser() user: AuthenticatedUser, @Param('childId') childId: string) {
    return this.groups.status(user.id, childId);
  }

  /** DELETE /api/children/:childId/line-group — back to private messages. */
  @Delete('children/:childId/line-group')
  unlink(@CurrentUser() user: AuthenticatedUser, @Param('childId') childId: string) {
    return this.groups.unlink(user.id, childId);
  }
}

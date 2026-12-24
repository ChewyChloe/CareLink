import { Controller, Get, Param, ParseUUIDPipe, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { LedgerService } from './ledger.service';
import { renderVisitPack } from './visit-pack-pdf';
import { VisitPackService } from './visit-pack.service';

@Controller()
@UseGuards(AuthGuard)
export class VisitPackController {
  constructor(private readonly packs: VisitPackService, private readonly ledger: LedgerService) {}

  @Get('visit-pack/summary')
  summary(@CurrentUser() u: AuthenticatedUser, @Query('month') month: string) { return this.packs.summary(u.id, month); }

  @Get('visit-pack')
  async pdf(@CurrentUser() u: AuthenticatedUser, @Query('month') month: string, @Res() res: Response) {
    const pack = await this.packs.build(u.id, month);
    const buf = await renderVisitPack(pack, (key) => this.packs.photo(key));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="carelink-visit-${month}.pdf"; filename*=UTF-8''${encodeURIComponent(`${month}-托育訪視資料.pdf`)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(buf);
  }

  @Get('children/:id/ledger')
  check(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) { return this.ledger.checkFor(u.id, id); }

  @Get('children/:id/ledger/find')
  find(@CurrentUser() u: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string, @Query('code') code: string) { return this.ledger.find(u.id, id, code); }
}

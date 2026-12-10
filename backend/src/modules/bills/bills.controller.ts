import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Res, UseGuards } from '@nestjs/common';
import { IsArray, IsBoolean, IsIn, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AuthGuard, AuthenticatedUser } from '../auth/guards/auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { BillsService, Extra } from './bills.service';
import { renderBillPdf } from './bill-pdf';

export class SavePlanBody {
  @IsIn(['NEW_BABY', 'OLD_BABY']) template: string;
  @IsObject() plan: any;
}
export class AbsenceBody {
  @IsIn(['SICK', 'PERSONAL']) kind: string;
  @IsOptional() @IsBoolean() receipt?: boolean;
  @IsOptional() @IsString() @MaxLength(100) note?: string;
}
export class ExtrasBody { @IsArray() extras: Extra[]; }
export class CashBody {
  @IsString() @MaxLength(60) key: string;
  @IsBoolean() paid: boolean;
}
export class ClaimBody { @IsIn(['CASH', 'TRANSFER']) method: 'CASH' | 'TRANSFER'; }
export class PaidBody { @IsOptional() @IsIn(['CASH', 'TRANSFER']) method: 'CASH' | 'TRANSFER' | null; }

@Controller()
@UseGuards(AuthGuard, CsrfOriginGuard)
export class BillsController {
  constructor(private readonly bills: BillsService) {}

  @Get('children/:childId/rate-plan')
  plan(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string) { return this.bills.getPlan(u.id, childId); }

  @Put('children/:childId/rate-plan')
  savePlan(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Body() b: SavePlanBody) { return this.bills.savePlan(u.id, childId, b.template, b.plan); }

  @Post('children/:childId/rate-plan/check')
  @HttpCode(HttpStatus.OK)
  checkPlan(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string) { return this.bills.checkPlan(u.id, childId); }

  @Put('children/:childId/absences/:date')
  setAbsence(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('date') date: string, @Body() b: AbsenceBody) {
    return this.bills.setAbsence(u.id, childId, date, b);
  }

  @Delete('children/:childId/absences/:date')
  clearAbsence(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('date') date: string) { return this.bills.clearAbsence(u.id, childId, date); }

  @Get('children/:childId/bills/:period')
  month(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string) { return this.bills.month(u.id, childId, period); }

  @Put('children/:childId/bills/:period/extras')
  extras(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string, @Body() b: ExtrasBody) {
    return this.bills.setExtras(u.id, childId, period, b.extras);
  }

  @Put('children/:childId/bills/:period/cash')
  cash(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string, @Body() b: CashBody) {
    return this.bills.setCash(u.id, childId, period, b.key, b.paid);
  }

  @Post('children/:childId/bills/:period/send')
  @HttpCode(HttpStatus.OK)
  send(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string) { return this.bills.send(u.id, childId, period); }

  @Post('children/:childId/bills/:period/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string) { return this.bills.confirm(u.id, childId, period); }

  @Put('children/:childId/bills/:period/paid')
  paid(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string, @Body() b: PaidBody) {
    return this.bills.setPaid(u.id, childId, period, b.method ?? null);
  }

  @Post('children/:childId/bills/:period/paid-claim')
  @HttpCode(HttpStatus.OK)
  claimPaid(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string, @Body() b: ClaimBody) {
    return this.bills.claimPaid(u.id, childId, period, b.method);
  }

  @Get('children/:childId/bills/:period/pdf')
  async pdf(@CurrentUser() u: AuthenticatedUser, @Param('childId') childId: string, @Param('period') period: string, @Res() res: Response) {
    const m = await this.bills.forPdf(u.id, childId, period);
    const buf = await renderBillPdf({
      childName: m.child.name, period, bill: m.bill!, status: m.status,
      sentAt: m.sent_at, confirmedAt: m.confirmed_at, paidAt: m.paid_at, paidMethod: m.paid_method, days: m.days,
    });
    const name = `${m.child.name}-${period}-托育費用.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="carelink-${period}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(buf);
  }
}

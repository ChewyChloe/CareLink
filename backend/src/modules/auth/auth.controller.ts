import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards,
  BadRequestException,
  Logger,
  Query,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { AuthGuard, AuthenticatedUser } from './guards/auth.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import { IsNotEmpty, IsString } from 'class-validator';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { WEB_LOGIN_COOKIE, WEB_LOGIN_PATH, exchangeCode, readLoginCookie, startLogin, webLoginConfig } from './line-web-login';

export class LineSessionDto {
  @IsString()
  @IsNotEmpty()
  idToken!: string;
}

@Controller()
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(private readonly authService: AuthService) {}

  @Post(['auth/line-session', 'api/auth/line-session'])
  @UseGuards(CsrfOriginGuard)
  @HttpCode(HttpStatus.OK)
  async createLineSession(
    @Body() body: LineSessionDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!body?.idToken) {
      throw new BadRequestException('idToken is required');
    }

    const { token, user, cookieOptions } = await this.authService.loginWithLineIdToken(body.idToken);

    // Set HttpOnly + Secure + SameSite session cookie
    res.cookie(SessionService.COOKIE_NAME, token, cookieOptions);

    this.logger.log(`[Stage 6.5 Checkpoint] LIFF ID Token verified & CareLink HttpOnly session established (User=[MASKED], Provider=${user.line_provider_id})`);

    return {
      status: 'ok',
      user: {
        id: user.id,
        status: user.status,
      },
    };
  }

  /** Computer browsers: off to LINE's login page (see line-web-login.ts). */
  @Get('auth/line-web/start')
  startWebLogin(@Query('next') next: string, @Res() res: Response) {
    const config = webLoginConfig();
    if (!config) return res.redirect(302, '/?login_error=web_login_off');
    const { url, cookie } = startLogin(config, next);
    res.cookie(WEB_LOGIN_COOKIE, cookie, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 10 * 60 * 1000, path: WEB_LOGIN_PATH });
    return res.redirect(302, url);
  }

  /** Back from LINE: check it is the login we started, sign in, and return to the page. */
  @Get('auth/line-web/callback')
  async finishWebLogin(@Query('code') code: string, @Query('state') state: string, @Req() req: Request, @Res() res: Response) {
    const config = webLoginConfig();
    const started = readLoginCookie(req.cookies?.[WEB_LOGIN_COOKIE]);
    res.clearCookie(WEB_LOGIN_COOKIE, { path: WEB_LOGIN_PATH });
    if (!config) return res.redirect(302, '/?login_error=web_login_off');
    if (!started || !state || state !== started.state || !code) return res.redirect(302, '/?login_error=web_login_expired');
    try {
      const idToken = await exchangeCode(config, String(code));
      const { token, cookieOptions } = await this.authService.loginWithLineIdToken(idToken, { channelId: config.channelId, nonce: started.nonce });
      res.cookie(SessionService.COOKIE_NAME, token, cookieOptions);
      this.logger.log('Browser LINE Login: CareLink session established');
      return res.redirect(302, started.next);
    } catch (err: any) {
      this.logger.warn(`Browser LINE Login failed: ${err.message}`);
      return res.redirect(302, '/?login_error=web_login_failed');
    }
  }

  @Post(['auth/logout', 'api/auth/logout'])
  @UseGuards(CsrfOriginGuard)
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token =
      req.cookies?.[SessionService.COOKIE_NAME] ||
      (req.headers['authorization']?.startsWith('Bearer ')
        ? req.headers['authorization'].substring(7)
        : null);

    if (token) {
      const clearOptions = await this.authService.logout(token);
      res.cookie(SessionService.COOKIE_NAME, '', clearOptions);
    }

    return { status: 'ok' };
  }

  @Get(['me', 'api/me'])
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    const me = await this.authService.getMe(user.id);
    this.logger.log(`[Stage 6.5 Checkpoint] /api/me retrieved successfully (grants: ${me.grants.length})`);
    return me;
  }
}

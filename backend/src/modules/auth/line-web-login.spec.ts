import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import * as cookieParserModule from 'cookie-parser';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { HTTP_PREFIX_OPTIONS } from '../../http-prefix';
import { PrismaService } from '../../prisma/prisma.service';
import { WEB_LOGIN_COOKIE, readLoginCookie, safeNext } from './line-web-login';

const cookieParser = (cookieParserModule as any).default || cookieParserModule;

describe('logging in from a computer browser (LINE Login channel)', () => {
  const env = { ...process.env };
  const realFetch = global.fetch;
  let base = '';
  let app: any;
  const login = jest.fn();

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ controllers: [AuthController], providers: [
      { provide: AuthService, useValue: { loginWithLineIdToken: login } },
      { provide: ConfigService, useValue: { get: () => undefined } },
      { provide: SessionService, useValue: {} },
      { provide: PrismaService, useValue: {} },
    ] }).compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api', HTTP_PREFIX_OPTIONS);
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => { await app.close(); process.env = env; global.fetch = realFetch; });
  beforeEach(() => {
    process.env.LINE_LOGIN_CHANNEL_ID = '2000000001';
    process.env.LINE_LOGIN_CHANNEL_SECRET = 'test-secret';
    process.env.FRONTEND_ORIGIN = 'https://carelink.example.com';
    login.mockReset();
  });
  const get = (path: string, cookie?: string) => realFetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });

  it('says so when the LINE Login channel is not set up', async () => {
    delete process.env.LINE_LOGIN_CHANNEL_ID;
    const res = await get('/api/auth/line-web/start?next=/timeline');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/?login_error=web_login_off');
  });

  it('sends the browser to LINE and comes back to the same page once signed in', async () => {
    const start = await get('/api/auth/line-web/start?next=%2Ftimeline%3Fchild_id%3Dc1');
    const to = new URL(start.headers.get('location')!);
    expect(to.origin + to.pathname).toBe('https://access.line.me/oauth2/v2.1/authorize');
    expect(to.searchParams.get('client_id')).toBe('2000000001');
    expect(to.searchParams.get('redirect_uri')).toBe('https://carelink.example.com/api/auth/line-web/callback');
    expect(to.searchParams.get('scope')).toBe('openid profile');
    const setCookie = start.headers.get('set-cookie')!;
    expect(setCookie).toMatch(/HttpOnly/i);
    const value = setCookie.split(';')[0];
    const remembered = readLoginCookie(decodeURIComponent(value.split('=')[1]))!;
    expect(remembered).toMatchObject({ state: to.searchParams.get('state'), nonce: to.searchParams.get('nonce'), next: '/timeline?child_id=c1' });

    global.fetch = jest.fn(async () => new Response(JSON.stringify({ id_token: 'id-token-from-line' }), { status: 200 })) as any;
    login.mockResolvedValue({ token: 'session-token', cookieOptions: { httpOnly: true, path: '/' } });
    const back = await get(`/api/auth/line-web/callback?code=abc&state=${remembered.state}`, value);
    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toBe('/timeline?child_id=c1');
    expect(back.headers.get('set-cookie')).toContain(`${SessionService.COOKIE_NAME}=session-token`);
    expect(login).toHaveBeenCalledWith('id-token-from-line', { channelId: '2000000001', nonce: remembered.nonce });
    const body = String((global.fetch as jest.Mock).mock.calls[0][1].body);
    expect(body).toContain('grant_type=authorization_code');
    expect(body).toContain('client_secret=test-secret');
  });

  it('refuses a return it did not start', async () => {
    const start = await get('/api/auth/line-web/start');
    const value = start.headers.get('set-cookie')!.split(';')[0];
    expect((await get('/api/auth/line-web/callback?code=abc&state=someone-else', value)).headers.get('location')).toBe('/?login_error=web_login_expired');
    expect((await get('/api/auth/line-web/callback?code=abc&state=x')).headers.get('location')).toBe('/?login_error=web_login_expired');
    expect(login).not.toHaveBeenCalled();
  });

  it('only returns to a page of this app', () => {
    expect(safeNext('/billing?x=1')).toBe('/billing?x=1');
    for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '/api/auth/line-web/start', undefined]) expect(safeNext(bad)).toBe('/');
    expect(WEB_LOGIN_COOKIE).toBe('cl_line_web');
  });
});

import { randomBytes } from 'crypto';
import { appOrigin } from '../../common/liff';

/**
 * Logging in from a computer browser. The LINE mini app only logs in inside the phone LINE app
 * (elsewhere LINE shows "scan with your phone"), so browsers use a LINE Login channel in the
 * same provider: the same person gets the same LINE user ID, so the same CareLink account.
 *
 *   /api/auth/line-web/start?next=/timeline  → LINE's login page
 *   /api/auth/line-web/callback              → session cookie, then back to `next`
 */
export const WEB_LOGIN_COOKIE = 'cl_line_web';
export const WEB_LOGIN_PATH = '/api/auth/line-web';

export interface WebLoginConfig { channelId: string; channelSecret: string; origin: string }

/** LINE_LOGIN_CHANNEL_ID / _SECRET and the app's https address, or null when not set up. */
export function webLoginConfig(env: NodeJS.ProcessEnv = process.env): WebLoginConfig | null {
  const channelId = (env.LINE_LOGIN_CHANNEL_ID || '').trim();
  const channelSecret = (env.LINE_LOGIN_CHANNEL_SECRET || '').trim();
  const origin = appOrigin(env);
  return channelId && channelSecret && origin ? { channelId, channelSecret, origin } : null;
}

/** Only a path in this app: never another site. */
export function safeNext(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : '';
  return s.startsWith('/') && !s.startsWith('//') && !s.includes('\\') && !s.startsWith(WEB_LOGIN_PATH) ? s : '/';
}

export const redirectUri = (c: WebLoginConfig) => `${c.origin}${WEB_LOGIN_PATH}/callback`;

/** Where to send the browser, and what to remember in a short-lived cookie to check on return. */
export function startLogin(c: WebLoginConfig, next: unknown) {
  const state = randomBytes(16).toString('hex');
  const nonce = randomBytes(16).toString('hex');
  const url = 'https://access.line.me/oauth2/v2.1/authorize?' + new URLSearchParams({
    response_type: 'code', client_id: c.channelId, redirect_uri: redirectUri(c), state, scope: 'openid profile', nonce,
  }).toString();
  return { url, cookie: Buffer.from(JSON.stringify({ state, nonce, next: safeNext(next) })).toString('base64url') };
}

/** The remembered login, if the cookie is readable. */
export function readLoginCookie(raw: unknown): { state: string; nonce: string; next: string } | null {
  try {
    const v = JSON.parse(Buffer.from(String(raw || ''), 'base64url').toString('utf8'));
    return typeof v?.state === 'string' && typeof v?.nonce === 'string' ? { state: v.state, nonce: v.nonce, next: safeNext(v.next) } : null;
  } catch {
    return null;
  }
}

/** Trades LINE's one-time code for the ID token. */
export async function exchangeCode(c: WebLoginConfig, code: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await fetchImpl('https://api.line.me/oauth2/v2.1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(c), client_id: c.channelId, client_secret: c.channelSecret }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || typeof data?.id_token !== 'string') throw new Error(`LINE token exchange failed (HTTP ${res.status}${data?.error ? ` ${data.error}` : ''})`);
  return data.id_token;
}

/**
 * The LIFF ID for links into the mini app, e.g. 2011632269-AbCd. Accepts the whole app link too
 * (https://miniapp.line.me/… or https://liff.line.me/…), as the frontend does, and keeps only the ID.
 */
export function liffIdFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.LINE_LIFF_ID || env.VITE_LIFF_ID || '').trim();
  return raw.replace(/^https?:\/\/(?:miniapp|liff)\.line\.me\//, '').replace(/[/?#].*$/, '').trim();
}

/** The app's own HTTPS address (first https entry of FRONTEND_ORIGIN), or null. */
export function appOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  return (env.FRONTEND_ORIGIN || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).find((s) => s.startsWith('https://')) || null;
}

const MINI_APP_LINK = /^https:\/\/(?:liff|miniapp)\.line\.me\/[^/?#]+(.*)$/;

/**
 * LINE on a computer cannot open mini app links (it shows a "scan with your phone" page), so every
 * link into the app also gets altUri.desktop: the same page on the app's own address, opened in the
 * computer's browser. Phones keep the mini app link. Returns a copy; unchanged without an origin.
 */
export function withDesktopLinks<T>(node: T, origin: string | null = appOrigin()): T {
  if (!origin) return node;
  const walk = (n: any): any => {
    if (Array.isArray(n)) return n.map(walk);
    if (!n || typeof n !== 'object') return n;
    const out: any = {};
    for (const [k, v] of Object.entries(n)) out[k] = walk(v);
    if (out.type === 'uri' && typeof out.uri === 'string' && !out.altUri) {
      const m = out.uri.match(MINI_APP_LINK);
      if (m) out.altUri = { desktop: origin + (m[1].startsWith('/') ? m[1] : `/${m[1]}`) };
    }
    return out;
  };
  return walk(node);
}

/**
 * The LIFF ID for links into the mini app, e.g. 2011632269-AbCd. Accepts the whole app link too
 * (https://miniapp.line.me/… or https://liff.line.me/…), as the frontend does, and keeps only the ID.
 */
export function liffIdFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.LINE_LIFF_ID || env.VITE_LIFF_ID || '').trim();
  return raw.replace(/^https?:\/\/(?:miniapp|liff)\.line\.me\//, '').replace(/[/?#].*$/, '').trim();
}

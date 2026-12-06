/**
 * The LIFF ID that "open CareLink" links in LINE messages point at (https://liff.line.me/<LIFF ID>/...).
 * It is the same value the frontend is built with, so VITE_LIFF_ID is enough; LINE_LIFF_ID overrides it.
 * Not LINE_MINI_APP_CHANNEL_ID: that is the channel's number, used to check login tokens.
 */
export function liffIdFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  return (env.LINE_LIFF_ID || env.VITE_LIFF_ID || '').trim();
}

import { liffIdFromEnv } from './liff';

describe('LIFF ID for links in LINE messages', () => {
  it('uses the LIFF ID the frontend is built with, never the channel number', () => {
    expect(liffIdFromEnv({ VITE_LIFF_ID: '2011632269-AbCd', LINE_MINI_APP_CHANNEL_ID: '2011632269' } as any)).toBe('2011632269-AbCd');
    expect(liffIdFromEnv({ VITE_LIFF_ID: 'a', LINE_LIFF_ID: ' b ' } as any)).toBe('b');
    expect(liffIdFromEnv({ LINE_MINI_APP_CHANNEL_ID: '2011632269' } as any)).toBe('');
  });
  it('keeps only the ID when the whole app link was pasted', () => {
    expect(liffIdFromEnv({ VITE_LIFF_ID: 'https://miniapp.line.me/2011632269-AbCd' } as any)).toBe('2011632269-AbCd');
    expect(liffIdFromEnv({ VITE_LIFF_ID: ' https://liff.line.me/2011632269-AbCd/ ' } as any)).toBe('2011632269-AbCd');
  });
});

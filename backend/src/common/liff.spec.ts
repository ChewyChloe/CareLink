import { appOrigin, liffIdFromEnv, withDesktopLinks } from './liff';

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

describe('links that also open on LINE for computers', () => {
  const origin = 'https://carelink.example.com';
  it('adds the same page on the app address as altUri.desktop', () => {
    const card = { footer: { contents: [
      { type: 'button', action: { type: 'uri', label: '看', uri: 'https://liff.line.me/123-ab/timeline?child_id=c1' } },
      { type: 'box', action: { type: 'uri', label: '首頁', uri: 'https://miniapp.line.me/123-ab' } },
      { type: 'button', action: { type: 'postback', label: '確認', data: 'x' } },
      { type: 'button', action: { type: 'uri', label: '別的', uri: 'https://example.org/' } },
    ] } };
    const out: any = withDesktopLinks(card, origin);
    expect(out.footer.contents[0].action.altUri).toEqual({ desktop: 'https://carelink.example.com/timeline?child_id=c1' });
    expect(out.footer.contents[1].action.altUri).toEqual({ desktop: 'https://carelink.example.com/' });
    expect(out.footer.contents[2].action.altUri).toBeUndefined();
    expect(out.footer.contents[3].action.altUri).toBeUndefined();
    expect((card.footer.contents[0].action as any).altUri).toBeUndefined(); // the original is not changed
  });
  it('leaves links alone without an https app address', () => {
    const a = { type: 'uri', uri: 'https://liff.line.me/1/x' };
    expect(withDesktopLinks(a, null)).toBe(a);
    expect(appOrigin({ FRONTEND_ORIGIN: 'http://localhost:5173, https://a.example.com/' } as any)).toBe('https://a.example.com');
  });
});


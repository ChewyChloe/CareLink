import { CommerceDataMinimizer } from './commerce/data-minimizer';
import { ShopLinksProvider, searchWords } from './commerce/shop-links';

describe('where to buy', () => {
  const shops = new ShopLinksProvider();
  const now = new Date('2026-12-24T02:00:00Z');

  it('sends the item and size and nothing else', () => {
    const r = shops.getLinks({ itemCategory: '小米的尿布', size: 'M', quantity: '1包' }, now);
    expect(r.query).toBe('嬰兒尿布 M');
    for (const l of r.links) {
      expect(l.url).toMatch(/^https:\/\//);
      expect(decodeURIComponent(l.url)).not.toContain('小米');
    }
    expect(r.links.filter((l) => l.kind !== 'NEARBY').every((l) => decodeURIComponent(l.url).includes('嬰兒尿布 M'))).toBe(true);
  });

  it('puts price comparison first with days to go, and shops nearby first when it is needed tomorrow', () => {
    const at = (h: number) => shops.getLinks({ itemCategory: '尿布', dueDate: new Date(now.getTime() + h * 3600_000) }, now).links[0];
    expect(at(96).kind).toBe('COMPARE');
    expect(at(20).name).toBe('附近的藥局');
  });

  it('never shows a price of its own', () => {
    expect(JSON.stringify(shops.getLinks({ itemCategory: '濕紙巾' }, now))).not.toMatch(/NT\$|\d+ ?元/);
  });

  it('keeps names, phone numbers and odd sizes out of the search words', () => {
    expect(searchWords('湯圓的水壺')).toBe('水壺');
    expect(searchWords('打給 0912345678')).toBe('嬰兒用品');
    expect(searchWords('尿布', '王小明')).toBe('嬰兒尿布');
    expect(searchWords('尿布', 'xl 號', '滿意寶寶')).toBe('滿意寶寶 嬰兒尿布 XL');
  });
});

describe('Commerce privacy', () => {
  describe('2. Data Minimization & Privacy Protection Enforcement', () => {
    it('should strictly throw error when sensitive child health data or PII is passed to commerce layer', () => {
      const payloadsWithForbiddenKeys = [
        { itemCategory: '尿布', child_name: '小米' },
        { itemCategory: '尿布', childId: 'child-secret-uuid' },
        { itemCategory: '尿布', temperature: '38.5°C' },
        { itemCategory: '尿布', health_notes: '腹瀉發燒' },
        { itemCategory: '尿布', feeding_records: '11:40 喝奶 150ml' },
        { itemCategory: '尿布', notes: '老師說今天狀況不好' },
      ];

      for (const payload of payloadsWithForbiddenKeys) {
        expect(() => {
          CommerceDataMinimizer.minimize(payload);
        }).toThrow(/Data minimization violation/);
      }
    });

    it('should cleanly minimize allowed operational parameters without leaking non-commerce fields', () => {
      const cleanOperationalContext = {
        itemCategory: '尿布',
        size: 'M',
        quantity: '1包',
        due_at: '2026-10-10T10:00:00.000Z',
        preferredBrand: '滿意寶寶',
        extraIrrelevantClientField: 'some-random-flag',
      };

      const minimized = CommerceDataMinimizer.minimize(cleanOperationalContext);

      // Verify minimized payload contains allowed fields
      expect(minimized.itemCategory).toBe('尿布');
      expect(minimized.size).toBe('M');
      expect(minimized.quantity).toBe('1包');
      expect(minimized.preferredBrand).toBe('滿意寶寶');
      expect(minimized.dueDate).toBeInstanceOf(Date);

      // Verify extra fields dropped
      const keys = Object.keys(minimized);
      expect(keys).not.toContain('extraIrrelevantClientField');
      expect(keys).not.toContain('child_name');
      expect(keys).not.toContain('temperature');
    });
  });
});

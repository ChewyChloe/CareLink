import { Injectable } from '@nestjs/common';
import { CommerceDataMinimizer } from './data-minimizer';

export interface CommerceRequest {
  itemCategory: string;
  size?: string | null;
  quantity?: string | null;
  dueDate?: Date | null;
  preferredBrand?: string | null;
}

export interface ShopLink {
  /** COMPARE = price comparison site, SHOP = one shop's own search, NEARBY = map of shops around the phone. */
  kind: 'COMPARE' | 'SHOP' | 'NEARBY';
  name: string;
  hint: string;
  url: string;
}

export interface ShopLinks {
  itemCategory: string;
  size: string | null;
  /** The words sent to the shops, and nothing else. */
  query: string;
  links: ShopLink[];
  disclaimer: string;
}

/** What parents call it → the words that find it. Plain 尿布 also brings up pet and adult ones. */
const SEARCH_WORDS: Array<[RegExp, string, 'baby' | 'any']> = [
  [/尿布|紙尿褲|尿褲/, '嬰兒尿布', 'baby'],
  [/濕紙巾|濕巾/, '嬰兒濕紙巾', 'baby'],
  [/奶粉/, '奶粉', 'baby'],
  [/奶瓶/, '奶瓶', 'baby'],
  [/奶嘴/, '奶嘴', 'baby'],
  [/副食品/, '嬰兒副食品', 'baby'],
  [/屁屁膏|護臀/, '護臀膏', 'baby'],
  [/圍兜/, '嬰兒圍兜', 'any'],
  [/衣|褲/, '嬰兒衣服', 'any'],
];
const SIZE = /^[A-Z0-9]{1,5}$/;
/** An address or a phone number is never part of what to buy. */
const PERSONAL = /\d{4,}|@|https?:/;

/** The search words for an item. Known items become their usual words, so a name typed beside them is left out. */
export function searchWords(item: string, size?: string | null, brand?: string | null): string {
  const known = SEARCH_WORDS.find(([re]) => re.test(item));
  const base = known ? known[1] : PERSONAL.test(item) ? '嬰兒用品' : item.replace(/^.{1,8}的/, '').trim().slice(0, 12) || '嬰兒用品';
  const s = (size || '').toUpperCase().replace(/號/g, '').trim();
  return [brand?.trim().slice(0, 12), base, SIZE.test(s) ? s : ''].filter(Boolean).join(' ');
}

const map = (words: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(words)}`;

/**
 * Where to buy an item: real searches at price comparison sites and shops, and a map of pharmacies
 * near the phone. No prices are copied here, because one that is a day old is already wrong.
 */
@Injectable()
export class ShopLinksProvider {
  getLinks(raw: Record<string, any>, now = new Date()): ShopLinks {
    const req = CommerceDataMinimizer.minimize(raw);
    const query = searchWords(req.itemCategory, req.size, req.preferredBrand);
    const q = encodeURIComponent(query);
    const baby = SEARCH_WORDS.some(([re, , sold]) => sold === 'baby' && re.test(req.itemCategory));
    const online: ShopLink[] = [
      { kind: 'COMPARE', name: '飛比價格', hint: '一次比各家網路商店的價格', url: `https://feebee.com.tw/s/?q=${q}` },
      { kind: 'COMPARE', name: 'BigGo', hint: '比價，也看得到以前的價格', url: `https://biggo.com.tw/s/${q}/` },
      { kind: 'SHOP', name: 'PChome 24h', hint: '到貨時間看商品頁', url: `https://24h.pchome.com.tw/search/?q=${q}` },
      { kind: 'SHOP', name: 'momo 購物', hint: '到貨時間看商品頁', url: `https://www.momoshop.com.tw/search/searchShop.jsp?keyword=${q}` },
    ];
    const nearby: ShopLink[] = [
      ...(baby ? [{ kind: 'NEARBY' as const, name: '附近的藥局', hint: '用地圖找，去之前先打電話問有沒有', url: map('藥局') }] : []),
      { kind: 'NEARBY', name: '附近的嬰兒用品店', hint: '用地圖找，去之前先打電話問有沒有', url: map('嬰兒用品店') },
    ];
    // Needed within a day and a half: a shop to walk to comes first.
    const soon = req.dueDate && req.dueDate.getTime() - now.getTime() <= 36 * 3600_000;
    return {
      itemCategory: req.itemCategory, size: req.size || null, query,
      links: soon ? [...nearby, ...online] : [...online, ...nearby],
      disclaimer: '價格和有沒有貨，以店家當下的頁面為準',
    };
  }
}

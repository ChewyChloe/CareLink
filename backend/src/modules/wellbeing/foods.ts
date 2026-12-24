import { taipeiDate } from '../daily-summary/day-digest';
import { CareFact, happened } from './day-facts';

/**
 * The foods in the meal records, with the day each was first eaten. A food is marked 留意 when a
 * reaction was recorded soon after one of the first times it was eaten. That is only two records
 * close together, not a cause, and the page says so.
 */
export type FoodStatus = 'OK' | 'WATCH' | 'AVOID';
export interface FoodItem {
  food: string;
  first_on: string;
  last_on: string;
  times: number;
  /** One of the foods Taiwan's labelling rules list as allergens. */
  allergen: boolean;
  status: FoodStatus | 'NEW' | 'TRIED';
  /** The reaction record that made it 留意: the words written and the day. */
  reaction: { on: string; text: string } | null;
  marked: { status: FoodStatus; note: string | null } | null;
}

/** name → other ways of writing it. */
const FOODS: Record<string, string[]> = {
  米: ['白粥', '稀飯', '米糊', '白飯', '米精', '十倍粥', '七倍粥', '五倍粥', '米餅', '軟飯', '燉飯', '粥', '飯', '糜'], 麥: ['麥精', '麥糊', '小麥'], 燕麥: [],
  麵: ['麵條', '麵線', '烏龍麵', '義大利麵', '通心粉', '貓耳朵'], 麵包: ['吐司', '饅頭'], 馬鈴薯: ['洋芋', '薯泥'], 地瓜: ['番薯', '甘薯'], 南瓜: [], 山藥: [], 芋頭: ['芋泥'], 玉米: [],
  紅蘿蔔: ['胡蘿蔔'], 白蘿蔔: [], 高麗菜: [], 花椰菜: ['青花菜', '綠花椰', '白花椰', '花椰'], 菠菜: [], 青江菜: [], 小白菜: ['白菜'], 地瓜葉: [], 莧菜: [], 空心菜: [], 絲瓜: [], 冬瓜: [], 小黃瓜: ['黃瓜'], 番茄: ['蕃茄'], 洋蔥: [], 香菇: ['菇'], 豌豆: ['碗豆'], 四季豆: ['敏豆'], 木耳: [], 茄子: [],
  蘋果: [], 香蕉: [], 梨子: ['水梨', '西洋梨'], 木瓜: [], 芒果: [], 奇異果: [], 草莓: [], 葡萄: [], 橘子: ['柑橘', '柳丁', '柳橙'], 西瓜: [], 哈密瓜: [], 火龍果: [], 酪梨: [], 芭樂: ['番石榴'], 藍莓: [], 水蜜桃: ['桃子'], 鳳梨: [],
  蛋黃: [], 蛋白: [], 雞蛋: ['蒸蛋', '炒蛋', '水煮蛋', '蛋花', '全蛋', '蛋'], 豆腐: ['豆花'], 黃豆: ['大豆', '毛豆', '豆漿'], 紅豆: [], 綠豆: [],
  雞肉: ['雞胸', '雞腿', '雞湯'], 豬肉: ['肉末', '絞肉', '排骨'], 牛肉: ['牛肉泥'], 豬肝: ['肝泥'], 鮭魚: [], 鱈魚: [], 鯛魚: [], 鱸魚: [], 魩仔魚: ['吻仔魚'], 鮪魚: [], 魚: ['魚肉', '魚泥', '魚湯'], 蝦: ['蝦仁', '蝦泥'], 螃蟹: ['蟹肉'], 蛤蜊: ['蛤仔'], 干貝: [],
  優格: ['優酪乳'], 起司: ['乳酪', '起士'], 鮮奶: ['牛奶', '牛乳'], 羊奶: [], 花生: [], 堅果: ['核桃', '腰果', '杏仁'], 芝麻: [], 海苔: ['紫菜'], 蜂蜜: [],
};
const ALLERGENS = new Set(['蝦', '螃蟹', '芒果', '花生', '鮮奶', '羊奶', '優格', '起司', '蛋黃', '蛋白', '雞蛋', '堅果', '芝麻', '麥', '燕麥', '麵', '麵包', '黃豆', '豆腐', '鮭魚', '鱈魚', '鯛魚', '鱸魚', '魩仔魚', '鮪魚', '魚']);

const WORDS = Object.entries(FOODS).flatMap(([food, also]) => [food, ...also].map((w) => ({ w, food }))).sort((a, b) => b.w.length - a.w.length);

/** The foods named in a meal's words. The longest name wins, so 蛋黃 is not also 蛋, and 地瓜葉 is not 地瓜. */
export function foodsIn(text: string): string[] {
  let rest = text.replace(/早餐|午餐|晚餐|早飯|午飯|晚飯|吃飯|餵飯|配方奶|母奶|牛奶盒/g, ' ');
  // "不吃蛋" / "沒吃魚" is not a food eaten.
  rest = rest.replace(/(不吃|沒吃|沒有吃|不要|不愛|拒吃)[^，。、\s,]*/g, ' ');
  const found: string[] = [];
  for (const { w, food } of WORDS) {
    if (!rest.includes(w)) continue;
    rest = rest.split(w).join(' ');
    if (!found.includes(food)) found.push(food);
  }
  return found;
}

const REACTION = /過敏|紅疹|疹子|起疹|蕁麻疹|發癢|很癢|嘴[巴唇]?腫|臉腫|眼[睛皮]?腫|嘔吐|吐了|腹瀉|拉肚子|水便|落屎|漏屎/;
const WITHIN_MS = 48 * 3600_000;
/** A reaction only points at a food that is still new. */
const NEW_TIMES = 3;

function reactionText(f: CareFact): string | null {
  const p = f.payload;
  const said = [p.description, p.note, p.content, p.consistency].filter((x): x is string => typeof x === 'string').join(' ');
  if (!['HEALTH', 'BOWEL_MOVEMENT', 'NOTE'].includes(f.type)) return null;
  const m = REACTION.exec(said);
  if (!m || /(沒有|沒|無|未)[^，。,]{0,4}$/.test(said.slice(0, m.index))) return null;
  return said.trim().slice(0, 40);
}

export function foodList(facts: CareFact[], marks: Array<{ food: string; status: string; note: string | null }>): FoodItem[] {
  const live = facts.filter(happened).sort((a, b) => a.at.getTime() - b.at.getTime());
  const reactions = live.flatMap((f) => { const text = reactionText(f); return text ? [{ at: f.at, text }] : []; });
  const eaten = new Map<string, Date[]>();
  for (const f of live) {
    if (f.type !== 'MEAL' || f.payload.completion === 'REFUSED') continue;
    for (const food of foodsIn([f.payload.description, f.payload.note].filter(Boolean).join('、'))) eaten.set(food, [...(eaten.get(food) || []), f.at]);
  }
  const names = new Set([...eaten.keys(), ...marks.map((m) => m.food)]);
  const items = [...names].map((food): FoodItem => {
    const at = eaten.get(food) || [];
    const mark = marks.find((m) => m.food === food) || null;
    const hit = reactions.find((r) => {
      const before = at.filter((t) => t < r.at);
      return before.length > 0 && before.length <= NEW_TIMES && r.at.getTime() - before[before.length - 1].getTime() <= WITHIN_MS;
    });
    return {
      food, first_on: at.length ? taipeiDate(at[0]) : '', last_on: at.length ? taipeiDate(at[at.length - 1]) : '', times: at.length,
      allergen: ALLERGENS.has(food),
      status: mark ? (mark.status as FoodStatus) : hit ? 'WATCH' : at.length < NEW_TIMES ? 'NEW' : 'TRIED',
      reaction: hit ? { on: taipeiDate(hit.at), text: hit.text } : null,
      marked: mark ? { status: mark.status as FoodStatus, note: mark.note } : null,
    };
  });
  const rank = { AVOID: 0, WATCH: 1, NEW: 2, TRIED: 3, OK: 3 };
  return items.sort((a, b) => rank[a.status] - rank[b.status] || b.first_on.localeCompare(a.first_on) || a.food.localeCompare(b.food, 'zh-TW'));
}

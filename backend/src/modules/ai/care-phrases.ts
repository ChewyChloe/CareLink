/**
 * Everyday ways parents and caregivers say each care event, typed or spoken.
 * One list feeds both the AI prompt and the rule-based fallback, so add a phrase here once.
 * Order matters for the fallback: earlier types win (尿布有便便 is a diaper change, 吃奶 is milk, not a meal).
 */
export const CARE_PHRASES = {
  MEDICATION: ['吃藥', '餵藥', '用藥', '給藥', '藥水', '退燒藥', '感冒藥', '塗藥', '擦藥', '糖漿', '塞劑', '食藥', '呷藥', '抹藥', '灌藥'],
  TEMPERATURE: ['體溫', '耳溫', '額溫', '腋溫', '肛溫', '量溫度', '度C', '°C'],
  GROWTH_MEASUREMENT: ['身高', '體重', '頭圍'],
  HYGIENE: ['洗澡', '泡澡', '擦澡', '洗頭', '清潔', '換衣服', '換衣', '換褲子', '洗手', '刷牙', '擦牙', '口腔清潔', '洗身軀', '洗浴', '換衫'],
  DIAPER: ['換尿布', '換了尿布', '換過尿布', '換布布', '尿布濕', '尿布有', '尿濕', '尿尿', '尿苴', '尿帕', '放尿'],
  BOWEL_MOVEMENT: ['大便', '排便', '便便', '臭臭', '拉肚子', '拉屎', '拉便便', '軟便', '水便', '放屎', '落屎', '漏屎', '嗯嗯'],
  FEED: ['喝奶', '喝ㄋㄟ', 'ㄋㄟㄋㄟ', '吃奶', '餵奶', '親餵', '瓶餵', '配方奶', '母乳', '奶粉', '喝水', '喝東西', '喝了', '喝', '奶', '啉奶', '啉牛奶', '啉水', '呷奶', '食奶', '飲奶', '啉'],
  SLEEP_START: ['睡著', '睡了', '睡覺', '入睡', '午睡', '睡午覺', '午覺', '小睡', '哄睡', '去睡', '躺平', '睏去', '咧睏', '在睏', '去睏', '睏中晝', '睏晝'],
  SLEEP_END: ['醒來', '睡醒', '醒了', '醒', '起床', '睏醒', '睏飽'],
  CHECK_OUT: ['接走', '接回', '帶回家', '帶走', '回家', '離開', '轉去', '返去'],
  CHECK_IN: ['送到', '送來', '抵達', '進托', '入托', '到保母家', '到家'],
  ACTIVITY: ['繪本', '共讀', '讀書', '看書', '唱歌', '散步', '公園', '溜滑梯', '玩沙', '玩水', '玩球', '積木', '黏土', '畫畫', '爬行', '練習走路', '遊戲', '玩', '𨑨迌', '七逃'],
  HEALTH: ['感冒', '咳嗽', '流鼻水', '鼻塞', '發燒', '生病', '不舒服', '嘔吐', '吐了', '受傷', '跌倒', '摔倒', '撞到', '擦傷', '流血', '紅疹', '過敏', '跋倒', '嗽', '烏青'],
  NOTE: ['備註', '叮嚀', '留言', '想跟家長說', '跟媽媽說', '跟爸爸說'],
  MEAL: ['副食品', '吃飯', '吃東西', '吃點心', '點心', '早餐', '午餐', '晚餐', '午飯', '餵飯', '吃粥', '吃麵', '果泥', '米餅', '餅乾', '水果', '吃完', '吃了', '吃', '食飯', '呷飯', '食糜', '呷糜', '呷點心', '呷'],
} as const;

/**
 * 台語 words caregivers mix into 華語, and what they mean. The record words above are in
 * CARE_PHRASES; these are the rest: verbs, times of day, amounts and people.
 */
export const TAIGI_GLOSSARY: Array<[string, string]> = [
  ['啉、飲', '喝'], ['呷、食', '吃（呷奶、食奶是喝奶）'], ['睏', '睡'], ['睏去', '睡著'], ['睏醒、睏飽', '睡醒'],
  ['放尿', '尿尿'], ['放屎', '大便'], ['落屎、漏屎', '拉肚子'], ['尿苴仔、尿帕仔', '尿布'], ['糜', '粥'],
  ['洗身軀、洗浴', '洗澡'], ['換衫', '換衣服'], ['跋倒', '跌倒'], ['嗽', '咳嗽'], ['烏青', '瘀青'], ['𨑨迌、七逃', '玩'],
  ['轉去、返去', '回家（家長來接時是接走）'], ['囡仔、紅嬰仔、嬰仔', '寶寶'],
  ['透早、早起', '早上'], ['中晝', '中午'], ['下晡', '下午'], ['暗時、下昏', '晚上'], ['今仔日', '今天'], ['昨昏', '昨天'], ['拄才、頭拄仔', '剛剛'], ['這馬', '現在'],
  ['百二、一百二', '120'], ['百五、一百五', '150'], ['百八、一百八', '180'], ['兩百', '200'],
  ['無', '沒有（無啉是沒喝）'], ['攏', '都'], ['淡薄仔、一屑仔', '一點點'],
];

/** Words that only turn up when someone is speaking 台語. */
export const TAIGI_HINT = /啉|睏|呷|食飯|食糜|食奶|放尿|放屎|落屎|漏屎|尿苴|尿帕|洗身軀|洗浴|跋倒|轉去|囡仔|嬰仔|下晡|中晝|暗時|透早|今仔日|昨昏|拄才|𨑨迌/;

export type PhraseType = keyof typeof CARE_PHRASES;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A regex matching any phrase of the type. */
export const phraseRegex = (type: PhraseType) => new RegExp(CARE_PHRASES[type].map(escape).join('|'));

/** The prompt section that tells the model these phrases all mean the same event. */
export const phrasePromptSection = () =>
  [
    '### EVERYDAY PHRASES',
    'Parents and caregivers use short, casual words. Treat each of these as the event type shown, as long as the rest of the message agrees:',
    ...(Object.keys(CARE_PHRASES) as PhraseType[]).map((t) => `- ${t}: ${CARE_PHRASES[t].join('、')}`),
    '',
    '### TAIWANESE (台語) MIXED IN',
    'Caregivers mix 台語 into 華語, typed or from speech recognition. Read these as their 華語 meaning. source_span still copies the words as written:',
    ...TAIGI_GLOSSARY.map(([said, means]) => `- ${said} = ${means}`),
    '',
    '- Numbers (temperature, dose, height, weight) are copied exactly as said; when one is not said, leave it out and list the field in missing_fields.',
    '- A diaper change with 便便 in it is one DIAPER (condition SOILED), not also a BOWEL_MOVEMENT.',
    '- A bare 喝 or 喝東西 is FEED; a bare 吃 or 吃東西 is MEAL, except 吃奶 (FEED) and 吃藥 (MEDICATION).',
  ].join('\n');

/** The app's four activity kinds, read from what was done; 其他 when none fits. */
export function activityTypeOf(title: string): string {
  if (/繪本|共讀|讀書|看書|故事/.test(title)) return '認知共讀';
  if (/散步|公園|戶外|出門/.test(title)) return '戶外散步';
  if (/爬|走路|跑|跳|球|溜滑梯|翻身/.test(title)) return '大肌肉';
  if (/沙|水|黏土|積木|畫|唱歌|音樂/.test(title)) return '感官探索';
  return '其他';
}

/** The app's hygiene kinds, read from the words; OTHER when none fits. */
export function hygieneTypeOf(text: string): 'BATH' | 'CLOTHING_CHANGE' | 'HAND_WASH' | 'ORAL_CARE' | 'OTHER' {
  if (/洗澡|泡澡|擦澡|洗頭|洗身軀|洗浴/.test(text)) return 'BATH';
  if (/換衣|換褲|換衫/.test(text)) return 'CLOTHING_CHANGE';
  if (/洗手/.test(text)) return 'HAND_WASH';
  if (/刷牙|擦牙|口腔/.test(text)) return 'ORAL_CARE';
  return 'OTHER';
}

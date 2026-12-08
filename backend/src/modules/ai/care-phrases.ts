/**
 * Everyday ways parents and caregivers say each care event, typed or spoken.
 * One list feeds both the AI prompt and the rule-based fallback, so add a phrase here once.
 * Order matters for the fallback: earlier types win (吃奶 is milk, not a meal; 大便 is a bowel movement).
 */
export const CARE_PHRASES = {
  BOWEL_MOVEMENT: ['大便', '排便', '便便', '臭臭', '拉肚子', '拉屎', '拉便便', '軟便', '水便'],
  FEED: ['喝奶', '喝ㄋㄟ', 'ㄋㄟㄋㄟ', '吃奶', '餵奶', '親餵', '瓶餵', '配方奶', '母乳', '奶粉', '喝水', '喝東西', '喝了', '喝', '奶'],
  SLEEP_START: ['睡著', '睡了', '睡覺', '入睡', '午睡', '睡午覺', '午覺', '小睡', '哄睡', '去睡', '躺平'],
  SLEEP_END: ['醒來', '睡醒', '醒了', '醒', '起床'],
  CHECK_OUT: ['接走', '接回', '帶回家', '帶走', '回家', '離開'],
  CHECK_IN: ['送到', '送來', '抵達', '進托', '入托', '到保母家', '到家'],
  MEAL: ['副食品', '吃飯', '吃東西', '吃點心', '點心', '早餐', '午餐', '晚餐', '午飯', '餵飯', '吃粥', '吃麵', '果泥', '米餅', '餅乾', '水果', '吃完', '吃了', '吃'],
} as const;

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
    '- A bare 喝 or 喝東西 is FEED; a bare 吃 or 吃東西 is MEAL, except 吃奶 (FEED) and 吃藥 (medication, unsupported).',
  ].join('\n');

import type { CareIconName } from '../components/ui/CareIcon';

export type Dot = 'green' | 'blue' | 'orange' | 'yellow';

/** Which sticker and which log-dot colour each event type uses. The dot follows the sticker's main colour. */
const MAP: Record<string, { icon: CareIconName; dot: Dot }> = {
  FEED: { icon: 'milk', dot: 'green' },
  MEAL: { icon: 'baby-food', dot: 'orange' },
  SLEEP_START: { icon: 'sleep', dot: 'blue' },
  SLEEP_END: { icon: 'sleep', dot: 'yellow' },
  DIAPER: { icon: 'diaper', dot: 'blue' },
  BOWEL_MOVEMENT: { icon: 'diaper', dot: 'blue' },
  HYGIENE: { icon: 'diaper', dot: 'blue' },
  TEMPERATURE: { icon: 'temperature', dot: 'orange' },
  MEDICATION: { icon: 'medicine', dot: 'orange' },
  HEALTH: { icon: 'medicine', dot: 'orange' },
  ACTIVITY: { icon: 'activity', dot: 'yellow' },
  GROWTH_MEASUREMENT: { icon: 'growth', dot: 'yellow' },
  NOTE: { icon: 'message', dot: 'yellow' },
  CHECK_IN: { icon: 'pickup', dot: 'green' },
  CHECK_OUT: { icon: 'pickup', dot: 'green' },
  PLANNED_PICKUP: { icon: 'pickup', dot: 'green' },
  NIGHT_STAY: { icon: 'sleep', dot: 'blue' },
};

export const eventSticker = (type: string) => MAP[type] || { icon: 'journal' as CareIconName, dot: 'yellow' as Dot };

export const DOT_CLASS: Record<Dot, string> = {
  green: 'bg-dot-green',
  blue: 'bg-dot-blue',
  orange: 'bg-dot-orange',
  yellow: 'bg-dot-yellow',
};

/** Entry categories (features/entry/categories.ts keys) to stickers. */
export const CATEGORY_STICKER: Record<string, CareIconName> = {
  FEED: 'milk', SLEEP: 'sleep', DIAPER: 'diaper', MEAL: 'baby-food', TEMPERATURE: 'temperature',
  PICKUP: 'pickup', MEDICATION: 'medicine', ACTIVITY: 'activity', GROWTH_MEASUREMENT: 'growth',
  BOWEL_MOVEMENT: 'diaper', HYGIENE: 'diaper', NOTE: 'message', HEALTH: 'medicine',
};

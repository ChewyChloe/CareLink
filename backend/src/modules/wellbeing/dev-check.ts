/**
 * Everyday questions before each of the six free screenings (國健署兒童發展篩檢, 113/7/1 起), asked of
 * the caregiver and the parents apart. The questions follow the public CDC "Learn the Signs" milestones;
 * they are not the screening form, and the answers are only put side by side, never scored.
 */
export type DevSide = 'CAREGIVER' | 'PARENT';
export type DevAnswerValue = 'YES' | 'NOT_YET' | 'UNSURE';
export const DEV_ANSWERS: Record<DevAnswerValue, string> = { YES: '會了', NOT_YET: '還沒', UNSURE: '沒注意到' };

export interface DevQuestion { key: string; area: string; text: string }
export interface DevStage {
  stage: number;
  /** Screening window in whole months: from (inclusive) to (exclusive). */
  from: number; to: number;
  window: string;
  /** Age in months the questions go out. */
  askAt: number;
  questions: DevQuestion[];
}

export const DEV_STAGES: DevStage[] = [
  { stage: 1, from: 6, to: 10, window: '6 個月到 10 個月', askAt: 6, questions: [
    { key: 'laugh', area: '人際', text: '逗寶寶時，會笑出聲音嗎' },
    { key: 'reach', area: '手部', text: '看到想要的玩具，會伸手去拿嗎' },
    { key: 'roll', area: '動作', text: '趴著時，會自己翻身變成躺著嗎' },
    { key: 'sounds', area: '語言', text: '你對寶寶發出聲音時，寶寶會發出聲音回應嗎' },
  ] },
  { stage: 2, from: 10, to: 18, window: '10 個月到 1 歲半', askAt: 12, questions: [
    { key: 'wave', area: '人際', text: '會揮手說再見嗎' },
    { key: 'no', area: '語言', text: '聽到「不可以」時，會停一下嗎' },
    { key: 'pinch', area: '手部', text: '會用拇指和食指捏起小東西嗎' },
    { key: 'cruise', area: '動作', text: '會扶著家具走路嗎' },
  ] },
  { stage: 3, from: 18, to: 24, window: '1 歲半到 2 歲', askAt: 18, questions: [
    { key: 'point', area: '人際', text: '會用手指有趣的東西給你看嗎' },
    { key: 'words', area: '語言', text: '除了爸爸媽媽，會試著說三個以上的詞嗎' },
    { key: 'scribble', area: '手部', text: '會拿筆亂畫嗎' },
    { key: 'walk', area: '動作', text: '不用扶，會自己走路嗎' },
  ] },
  { stage: 4, from: 24, to: 36, window: '2 歲到 3 歲', askAt: 24, questions: [
    { key: 'notice', area: '人際', text: '別人哭或難過時，會注意到嗎' },
    { key: 'two_words', area: '語言', text: '會把兩個詞連在一起說嗎，像是「還要奶」' },
    { key: 'spoon', area: '手部', text: '會自己用湯匙吃東西嗎' },
    { key: 'run', area: '動作', text: '會跑嗎' },
  ] },
  { stage: 5, from: 36, to: 60, window: '3 歲到 5 歲', askAt: 36, questions: [
    { key: 'join', area: '人際', text: '看到別的小朋友，會過去一起玩嗎' },
    { key: 'ask', area: '語言', text: '會問「誰、什麼、哪裡、為什麼」這類問題嗎' },
    { key: 'circle', area: '手部', text: '示範給他看後，會畫圓圈嗎' },
    { key: 'clothes', area: '動作', text: '會自己穿一些衣物嗎，像是外套或鬆的褲子' },
  ] },
  { stage: 6, from: 60, to: 84, window: '5 歲到未滿 7 歲', askAt: 60, questions: [
    { key: 'turns', area: '人際', text: '和別人玩時，會輪流或照規則玩嗎' },
    { key: 'story', area: '語言', text: '會說一個有前因後果的小故事嗎' },
    { key: 'buttons', area: '手部', text: '會自己扣一些扣子嗎' },
    { key: 'hop', area: '動作', text: '會單腳跳嗎' },
  ] },
];

/** Whole months between two YYYY-MM-DD dates; a child born on the 31st turns a month older on the last day of a short month. */
export function ageMonths(birth: string, today: string): number {
  const [y, m, d] = birth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return (ty - y) * 12 + (tm - m) - (td < Math.min(d, last) ? 1 : 0);
}

export const stageAt = (months: number) => DEV_STAGES.find((s) => months >= s.from && months < s.to) || null;

export const WHAT_TO_BRING = '兒童健康手冊和健保卡';
export const DEV_DISCLAIMER = '這是日常觀察的整理，不是篩檢表，也不是診斷。有擔心的地方，健檢時直接問醫師';

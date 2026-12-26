import { RatePlan } from '../billing/rate-plan';
import { toMinutes } from '../billing/month-engine';

/**
 * A pickup later than the end of the child's regular day care is 延托. Pure, so the rule has a test.
 * Only on the child's regular care days: on other days the stay is 臨托 and billed by the stay.
 */
export function overtimeMinutes(plan: RatePlan | null, date: string, holiday: boolean, pickup: string): number {
  if (!plan || plan.monthly.amount === null || holiday) return 0;
  const w = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (!plan.monthly.weekdays.includes(w === 0 ? 7 : w)) return 0;
  return Math.max(0, toMinutes(pickup) - toMinutes(plan.monthly.end));
}

export const fmtSpan = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} 小時 ${m} 分` : h ? `${h} 小時` : `${m} 分鐘`;
};

/** How many times the caregiver is asked in all, 20 minutes apart after the first. */
export const MAX_ASKS = 3;
export const ASK_AGAIN_MIN = 20;

const C = { ink: '#633A28', ink2: '#805E4C', raised: '#FEFCF7', sun: '#FED139', okSoft: '#E3F2E0', sky: '#E0ECFD' };
const text = (t: string, o: Record<string, any> = {}) => ({ type: 'text', text: t, color: C.ink, wrap: true, ...o });
const sunButton = (label: string, action: Record<string, any>) => ({
  type: 'box', layout: 'vertical', backgroundColor: C.sun, cornerRadius: 'xxl', paddingTop: 'md', paddingBottom: 'md',
  action, contents: [text(label, { weight: 'bold', size: 'md', align: 'center', wrap: false })],
});
const linkButton = (label: string, action: Record<string, any>) => ({ type: 'button', style: 'link', height: 'sm', color: C.ink2, action: { ...action, label } });

interface Face { title: string; big: string; detail: string[]; tint: string }
function card(base: string | null, f: Face, footer: any[]) {
  return {
    type: 'bubble', size: 'kilo',
    body: {
      type: 'box', layout: 'vertical', spacing: 'md', paddingAll: 'lg', backgroundColor: C.raised,
      contents: [
        {
          type: 'box', layout: 'horizontal', spacing: 'md', alignItems: 'center', backgroundColor: f.tint, cornerRadius: 'lg', paddingAll: 'md',
          contents: [
            ...(base ? [{ type: 'image', url: `${base}/line/pickup.png`, size: '48px', aspectMode: 'fit', aspectRatio: '1:1', flex: 0 }] : []),
            text(f.title, { size: 'lg', weight: 'bold', flex: 1 }),
          ],
        },
        text(f.big, { size: '3xl', weight: 'bold' }),
        ...f.detail.map((d) => text(d, { size: 'md', color: C.ink2 })),
      ],
    },
    footer: { type: 'box', layout: 'vertical', spacing: 'sm', paddingAll: 'md', backgroundColor: C.raised, contents: footer },
  };
}

export interface AskInput { eventId: string; child: string; pickup: string; scheduleEnd: string; overtime: number; round: number; assetBase: string | null }

/** Sent to the caregiver at the pickup time the parent gave. */
export function pickupAskCard(i: AskInput) {
  const f: Face = {
    title: `${i.child}今天會晚一點接`, big: i.pickup, tint: C.sky,
    detail: [`比平常的 ${i.scheduleEnd} 晚 ${fmtSpan(i.overtime)}，會算延托`, '接走了嗎？'],
  };
  return {
    alt: `${i.child}今天約 ${i.pickup} 接，接走了嗎？`,
    flex: card(i.assetBase, f, [
      sunButton('已接走', { type: 'postback', data: `action=pickup_done&event=${i.eventId}`, displayText: '已接走' }),
      ...(i.round < MAX_ASKS ? [linkButton('還沒，晚點再問我', { type: 'postback', data: `action=pickup_later&event=${i.eventId}&round=${i.round}`, displayText: '還沒接走' })] : []),
    ]),
  };
}

export interface DoneInput { child: string; time: string; overtime: number | null; month: number; cash: { childId: string; period: string; key: string } | null; appUrl: string | null; assetBase: string | null }

/** The answer to 已接走: what was recorded, and whether the 延托 was paid in cash today. */
export function pickupDoneCard(i: DoneInput) {
  const detail = i.overtime && i.cash
    ? [`延托 ${fmtSpan(i.overtime)} 已算進 ${i.month} 月帳單`, '這筆延托費今天收現金了嗎？']
    : ['今天沒有到達紀錄，還無法計算延托。補上到達時間後會自動計入帳單'];
  const footer: any[] = [];
  if (i.overtime && i.cash) {
    footer.push(sunButton('已收現金', { type: 'postback', data: `action=pickup_cash&child=${i.cash.childId}&period=${i.cash.period}&key=${i.cash.key}`, displayText: '已收現金' }));
    footer.push(linkButton('月底一起結算', { type: 'postback', data: 'action=pickup_monthly', displayText: '月底一起結算' }));
  }
  if (i.appUrl) footer.push(linkButton(i.overtime && i.cash ? '時間不對？到 App 修改' : '到 App 補記', { type: 'uri', uri: i.appUrl }));
  const f: Face = { title: `已記下${i.child}接走`, big: i.time, detail, tint: C.okSoft };
  return { alt: `已記下${i.child} ${i.time} 接走`, flex: card(i.assetBase, f, footer.length ? footer : [text(' ')]) };
}

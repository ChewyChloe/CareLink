import { assetBase, bubble, C, cardHeader, softButton, sunButton, text } from '../line/flex/card-style';
import { liffIdFromEnv } from '../../common/liff';
import { DEV_ANSWERS, DevAnswerValue, DevQuestion, DevStage } from './dev-check';
import { TrendItem } from './trends';

export const appLink = (path: string) => { const id = liffIdFromEnv(); return id ? `https://liff.line.me/${id}${path}` : null; };
const open = (label: string, path: string) => { const uri = appLink(path); return uri ? [softButton(label, { type: 'uri', label, uri })] : []; };
const tap = (label: string, data: Record<string, string>) => ({ type: 'postback', label, data: new URLSearchParams(data).toString(), displayText: label });
export interface Card { alt: string; flex: any }

export function trendCard(child: { id: string; name: string }, items: TrendItem[]): Card {
  return {
    alt: `${child.name}這幾天：${items.map((i) => i.title).join('、')}`,
    flex: bubble([
      cardHeader(assetBase(), { sticker: 'journal', tint: C.sunSoft, kicker: '和自己平常比', title: `${child.name}這幾天有點不一樣` }),
      ...items.map((i) => ({ type: 'box', layout: 'vertical', backgroundColor: C.well, cornerRadius: 'lg', paddingAll: 'md', spacing: 'xs', contents: [text(i.title, { weight: 'bold' }), text(i.detail, { size: 'sm', color: C.ink2 })] })),
      text('只是把紀錄放在一起比，不是診斷，也可能是漏掉紀錄。覺得寶寶不舒服，請看醫師', { size: 'xs', color: C.ink2 }),
    ], open('查看趨勢', `/reports?child_id=${child.id}`)),
  };
}

export function devCard(child: { id: string; name: string }, stage: DevStage, q: DevQuestion, no: number, first: boolean): Card {
  const ans = (a: DevAnswerValue) => tap(DEV_ANSWERS[a], { action: 'dev_answer', c: child.id, s: String(stage.stage), q: q.key, a });
  return {
    alt: `${child.name}的發展小問題：${q.text}`,
    flex: bubble([
      cardHeader(assetBase(), { sticker: 'activity', tint: C.okSoft, kicker: `${child.name}的發展小問題 ${no}/${stage.questions.length}`, title: q.text }),
      ...(first ? [text(`${stage.window}有一次免費的兒童發展篩檢，先記下平常看到的，健檢時給醫師參考`, { size: 'sm', color: C.ink2 })] : []),
    ], [sunButton(DEV_ANSWERS.YES, ans('YES')), softButton(DEV_ANSWERS.NOT_YET, ans('NOT_YET')), softButton(DEV_ANSWERS.UNSURE, ans('UNSURE'))]),
  };
}

export function devDoneCard(child: { id: string; name: string }, stage: DevStage): Card {
  return {
    alt: `${child.name}的觀察已記錄`,
    flex: bubble([
      cardHeader(assetBase(), { sticker: 'confirm', tint: C.okSoft, kicker: `${child.name}的發展小問題`, title: '已記錄，謝謝你' }),
      text(`保母和家長看到的會放在同一頁。${stage.window}都可以帶寶寶去做免費篩檢`, { size: 'sm', color: C.ink2 }),
    ], open('查看觀察摘要', `/development?child_id=${child.id}`)),
  };
}

export interface MedFace { id: string; childId: string; child: string; medicine: string; dosage: string; note: string | null; times: string[] }
const medFacts = (m: MedFace) => ({
  type: 'box', layout: 'vertical', backgroundColor: C.well, cornerRadius: 'lg', paddingAll: 'md', spacing: 'sm',
  contents: [text(m.medicine, { size: 'lg', weight: 'bold' }), text(`一次 ${m.dosage}`), text(m.times.join('、'), { color: C.ink2 }), ...(m.note ? [text(m.note, { size: 'sm', color: C.ink2 })] : [])],
});

/** First check: the caregiver has read what the parents asked. */
export function medNewCard(m: MedFace): Card {
  return {
    alt: `${m.child}要餵藥：${m.medicine} ${m.dosage}，${m.times.join('、')}`,
    flex: bubble([cardHeader(assetBase(), { sticker: 'medicine', tint: C.peach, kicker: '家長交代', title: `請幫${m.child}餵藥` }), medFacts(m), text('時間到會再提醒你', { size: 'sm', color: C.ink2 })],
      [sunButton('我看到了', tap('我看到了', { action: 'med_seen', id: m.id })), ...open('打開餵藥單', `/medication?child_id=${m.childId}`)]),
  };
}

/** Second check: after giving it. */
export function medDueCard(m: MedFace, late: boolean): Card {
  return {
    alt: `${late ? '還沒回報：' : ''}${m.child}餵藥時間 ${m.times[0]}，${m.medicine} ${m.dosage}`,
    flex: bubble([
      cardHeader(assetBase(), { sticker: 'medicine', tint: C.peach, kicker: late ? '還沒回報' : '餵藥時間', title: `${m.child} ${m.times[0]} 的藥` }), medFacts(m),
      text('餵之前，再對一次藥袋上的名字、藥名和劑量', { size: 'sm', color: C.ink2 }),
    ], [sunButton('已經餵了', tap('已經餵了', { action: 'med_given', id: m.id })), softButton('這次沒有餵', tap('這次沒有餵', { action: 'med_skip', id: m.id }))]),
  };
}

export function medPlainCard(m: MedFace, kind: 'CANCELLED' | 'SKIPPED'): Card {
  const title = kind === 'CANCELLED' ? '這次的藥不用餵了' : `${m.times[0]} 的藥沒有餵`;
  return {
    alt: `${m.child}：${title}（${m.medicine} ${m.dosage}）`,
    flex: bubble([cardHeader(assetBase(), { sticker: 'medicine', tint: C.peach, kicker: kind === 'CANCELLED' ? `${m.child}・家長取消` : `${m.child}・保母回報`, title }), medFacts(m)], open('打開餵藥單', `/medication?child_id=${m.childId}`)),
  };
}

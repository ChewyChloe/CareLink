import React, { useEffect, useState } from 'react';
import { BottomSheet, Button, CareIcon, InlineAlert, TextInput } from '../../components/ui';
import { eventTitle } from '../../lib/care-display';
import { eventSticker } from '../../lib/care-sticker';
import { cx } from '../../lib/cx';

/** One record the AI filled in (POST /api/children/:id/ai-fill). Nothing is saved until confirmed here. */
export interface FilledEntry {
  event_type: string;
  occurred_at: string | null;
  temporal_status: 'ACTUAL' | 'PLANNED';
  payload: Record<string, any>;
  needs: string[];
  heard: string;
}
export interface AiFillResult { transcript: string; entries: FilledEntry[]; manual: string[]; /** Two speech models heard different numbers. */ numbersApart?: { used: string[]; other: string[] } | null; /** Set by the app: said rather than typed. */ fromVoice?: boolean }

/** Kinds the AI does not fill in, mapped to the entry form that records them. */
export const MANUAL_CATEGORY: Record<string, string> = {
  DIAPER: 'DIAPER', TEMPERATURE: 'TEMPERATURE', MEDICATION: 'MEDICATION', BOWEL_MOVEMENT: 'BOWEL_MOVEMENT',
  ACTIVITY: 'ACTIVITY', HYGIENE: 'HYGIENE', GROWTH: 'GROWTH_MEASUREMENT', GROWTH_MEASUREMENT: 'GROWTH_MEASUREMENT', NOTE: 'NOTE', HEALTH: 'HEALTH',
};

type Field = { key: string; label: string; kind: 'text' | 'number' | 'choice'; required?: boolean; unit?: string; options?: Array<{ value: string; label: string }> };

/** The fields a caregiver can check or fix in the sheet, per record kind (milk and meals have their own). */
export const EDIT_FIELDS: Record<string, Field[]> = {
  DIAPER: [{ key: 'condition', label: '尿布狀況', kind: 'choice', required: true, options: [{ value: 'WET', label: '尿濕' }, { value: 'SOILED', label: '便便' }, { value: 'MIXED', label: '尿＋便' }, { value: 'DRY', label: '乾爽' }] }],
  HYGIENE: [{ key: 'hygiene_type', label: '項目', kind: 'choice', required: true, options: [{ value: 'BATH', label: '洗澡' }, { value: 'CLOTHING_CHANGE', label: '換衣服' }, { value: 'HAND_WASH', label: '洗手' }, { value: 'ORAL_CARE', label: '口腔清潔' }, { value: 'OTHER', label: '其他' }] }],
  BOWEL_MOVEMENT: [{ key: 'consistency', label: '形狀', kind: 'text' }, { key: 'color', label: '顏色', kind: 'text' }],
  ACTIVITY: [{ key: 'title', label: '做了什麼', kind: 'text', required: true }],
  NOTE: [{ key: 'content', label: '內容', kind: 'text', required: true }],
  TEMPERATURE: [{ key: 'value_celsius', label: '溫度', kind: 'number', unit: '°C', required: true }],
  MEDICATION: [{ key: 'medication_name', label: '藥品名稱', kind: 'text', required: true }, { key: 'dosage_text', label: '劑量', kind: 'text', required: true }],
  GROWTH_MEASUREMENT: [{ key: 'height_cm', label: '身高', kind: 'number', unit: 'cm' }, { key: 'weight_kg', label: '體重', kind: 'number', unit: 'kg' }, { key: 'head_circumference_cm', label: '頭圍', kind: 'number', unit: 'cm' }],
  HEALTH: [
    { key: 'condition', label: '狀況', kind: 'choice', required: true, options: [{ value: 'COLD', label: '感冒' }, { value: 'FEVER', label: '發燒' }, { value: 'SICK', label: '生病' }, { value: 'INJURY', label: '受傷' }] },
    { key: 'description', label: '說明', kind: 'text', required: true },
  ],
};
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === '';

interface Row extends FilledEntry { keep: boolean; time: string; amount: string; description: string }

const hm = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '');
const day = (iso: string | null) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(iso ? new Date(iso) : new Date());

/** What a row still lacks before it can be saved. */
function missing(r: Row): string | null {
  if (!r.time) return '請填寫時間';
  if (r.event_type === 'FEED' && !(Number(r.amount) > 0)) return '請填寫奶量';
  if (r.event_type === 'MEAL' && !r.description.trim()) return '請填寫吃了什麼';
  const fields = EDIT_FIELDS[r.event_type] || [];
  const empty = fields.find((f) => f.required && blank(r.payload[f.key]));
  if (empty) return `請填寫${empty.label}`;
  if (r.event_type === 'GROWTH_MEASUREMENT' && fields.every((f) => blank(r.payload[f.key]))) return '請至少填寫一項';
  if (fields.some((f) => f.kind === 'number' && !blank(r.payload[f.key]) && !(Number(r.payload[f.key]) > 0))) return '請填寫正確的數字';
  return null;
}

/** The request body for the usual manual entry endpoint. */
export function toSubmission(r: Row) {
  const payload = { ...r.payload };
  if (r.event_type === 'FEED') payload.amount = Number(r.amount);
  if (r.event_type === 'MEAL') payload.description = r.description.trim();
  if (r.event_type === 'PLANNED_PICKUP') payload.pickup_time = r.time;
  if (r.event_type === 'MEDICATION') payload.administered_at = r.time;
  for (const f of EDIT_FIELDS[r.event_type] || []) {
    if (blank(payload[f.key])) delete payload[f.key];
    else payload[f.key] = f.kind === 'number' ? Number(payload[f.key]) : typeof payload[f.key] === 'string' ? payload[f.key].trim() : payload[f.key];
  }
  return {
    event_type: r.event_type,
    occurred_at: `${day(r.occurred_at)}T${r.time}:00+08:00`,
    payload,
    ...(r.temporal_status === 'PLANNED' ? { temporal_status: 'PLANNED' as const } : {}),
  };
}

/** Shows what was heard and the records made from it; each can be fixed, left out, then saved together. */
export const AiFillSheet: React.FC<{
  result: AiFillResult | null;
  childName: string;
  manualLabels: Array<{ key: string; label: string }>;
  onClose: () => void;
  /** Saves one record; the sheet saves them in turn and keeps the ones not yet saved after an error. */
  onSave: (body: ReturnType<typeof toSubmission>) => Promise<void>;
  onDone: (saved: number) => void;
  onManual: (categoryKey: string) => void;
}> = ({ result, childName, manualLabels, onClose, onSave, onDone, onManual }) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    setRows((result?.entries || []).map((e) => ({
      ...e, keep: true, time: hm(e.occurred_at), amount: e.payload.amount ? String(e.payload.amount) : '', description: e.payload.description || '',
    })));
  }, [result]);

  const set = (i: number, patch: Partial<Row>) => setRows((old) => old.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const kept = rows.filter((r) => r.keep);
  const blocked = kept.some((r) => missing(r));

  async function save() {
    setBusy(true); setError('');
    let saved = 0;
    try {
      const skipped: string[] = [];
      for (const r of kept) {
        try {
          await onSave(toSubmission(r));
        } catch (e) {
          // Saved before (the same words said twice): leave it out and say so, keep going.
          if (!(e as Error).message?.startsWith('此紀錄已存在')) throw e;
          skipped.push((e as Error).message.replace(/^此紀錄已存在～/, ''));
          setRows((old) => old.filter((x) => x !== r));
          continue;
        }
        saved++;
        // A saved record leaves the list, so trying again never saves it twice.
        setRows((old) => old.filter((x) => x !== r));
      }
      if (skipped.length) {
        setError(`此紀錄已存在～${skipped.join('、')}`);
        if (saved) onDone(-saved);
        return;
      }
      onDone(saved);
    } catch (e) {
      setError(`${saved ? `已儲存 ${saved} 筆，` : ''}其餘存檔失敗：${(e as Error).message}`);
      if (saved) onDone(-saved);
    } finally { setBusy(false); }
  }

  return (
    <BottomSheet
      open={Boolean(result)}
      onClose={() => { if (!busy) onClose(); }}
      title="幫你整理好了"
      icon={<CareIcon name="confirm" size={40} />}
      footer={rows.length ? (
        <Button size="lg" block onClick={save} loading={busy} disabled={!kept.length || blocked}>
          {kept.length ? `記錄這 ${kept.length} 筆` : '沒有要記錄的'}
        </Button>
      ) : <Button size="lg" block variant="tonal" onClick={onClose}>知道了</Button>}
    >
      <div className="flex flex-col gap-4">
        {result && (
          <p className="rounded-[18px] bg-well px-4 py-3 text-[16px] leading-7 text-ink">
            <span className="block text-[13px] text-ink-2">{result.fromVoice ? '聽到的內容' : '你寫的內容'}</span>「{result.transcript}」
          </p>
        )}
        {result?.numbersApart && (
          <InlineAlert tone="warning">
            數字聽得不太確定，請確認時間和數量
            {result.numbersApart.other.length > 0 && `。也可能是 ${result.numbersApart.other.join('、')}`}
          </InlineAlert>
        )}
        {rows.length === 0 && <p className="text-[16px] text-ink-2">這段話裡沒有可以直接記錄的事。可以再說一次，或用上方的按鈕記錄</p>}
        <ul className="flex flex-col gap-3" aria-label={`${childName}的紀錄草稿`}>
          {rows.map((r, i) => {
            const need = r.keep ? missing(r) : null;
            const label = eventTitle(r.event_type);
            return (
              <li key={i} className={cx('rounded-[20px] border px-4 py-3 flex flex-col gap-3', r.keep ? 'bg-paper-raised border-rule' : 'bg-paper border-dashed border-rule opacity-60')}>
                <div className="flex items-center gap-3">
                  <CareIcon name={eventSticker(r.event_type).icon} size={44} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[18px] text-ink font-heavy">{label}{r.temporal_status === 'PLANNED' ? '（預計）' : ''}</p>
                    {r.heard && <p className="text-[13px] text-ink-2 truncate">「{r.heard}」</p>}
                  </div>
                  <label className="flex items-center gap-2 text-[15px] text-ink min-h-[44px]">
                    <input type="checkbox" checked={r.keep} onChange={(e) => set(i, { keep: e.target.checked })} className="w-5 h-5 accent-[rgb(var(--sun))]" />
                    記錄
                  </label>
                </div>
                {r.keep && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1 text-[13px] text-ink-2">時間
                      <TextInput type="time" value={r.time} onChange={(e) => set(i, { time: e.target.value })} aria-label={`${label}的時間`} />
                    </label>
                    {r.event_type === 'FEED' && (
                      <label className="flex flex-col gap-1 text-[13px] text-ink-2">奶量（ml）
                        <TextInput type="number" inputMode="numeric" min={1} max={500} value={r.amount} onChange={(e) => set(i, { amount: e.target.value })} aria-label="奶量" />
                      </label>
                    )}
                    {r.event_type === 'MEAL' && (
                      <label className="flex flex-col gap-1 text-[13px] text-ink-2">吃了什麼
                        <TextInput value={r.description} maxLength={60} onChange={(e) => set(i, { description: e.target.value })} aria-label="吃了什麼" />
                      </label>
                    )}
                    {(EDIT_FIELDS[r.event_type] || []).map((f) => (
                      f.kind === 'choice' ? (
                        <div key={f.key} role="group" aria-label={f.label} className="col-span-2 flex flex-col gap-1 text-[13px] text-ink-2">{f.label}
                          <div className="flex flex-wrap gap-2">
                            {f.options!.map((o) => (
                              <button key={o.value} type="button" aria-pressed={r.payload[f.key] === o.value}
                                onClick={() => set(i, { payload: { ...r.payload, [f.key]: o.value } })}
                                className={cx('h-11 px-4 rounded-full text-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink', r.payload[f.key] === o.value ? 'bg-sun text-ink font-heavy' : 'bg-well text-ink')}>{o.label}</button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <label key={f.key} className={cx('flex flex-col gap-1 text-[13px] text-ink-2', f.kind === 'text' && 'col-span-2')}>{f.label}{f.unit ? `（${f.unit}）` : ''}
                          <TextInput type={f.kind === 'number' ? 'number' : 'text'} inputMode={f.kind === 'number' ? 'decimal' : undefined} maxLength={f.kind === 'text' ? 120 : undefined}
                            value={r.payload[f.key] ?? ''} onChange={(e) => set(i, { payload: { ...r.payload, [f.key]: e.target.value } })} aria-label={f.label} />
                        </label>
                      )
                    ))}
                    {need && <p role="alert" className="col-span-2 text-[14px] text-error">{need}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {manualLabels.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-rule pt-3">
            <p className="text-[15px] text-ink-2">這些要另外記，點一下打開表單：</p>
            <div className="flex flex-wrap gap-2">
              {manualLabels.map((m) => (
                <button key={m.key} type="button" onClick={() => onManual(m.key)} className="h-11 px-4 rounded-full bg-well text-[16px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">{m.label}</button>
              ))}
            </div>
          </div>
        )}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
      </div>
    </BottomSheet>
  );
};

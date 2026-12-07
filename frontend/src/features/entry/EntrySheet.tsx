import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BottomSheet, Button, CareIcon, ChoiceChips, Icon, InlineAlert, NumberStepper, TextArea, TextInput } from '../../components/ui';
import { CATEGORY_STICKER } from '../../lib/care-sticker';
import { cx } from '../../lib/cx';
import { EntryCategory, FieldDef, Values, validate } from './categories';
import { MAX_EVENT_PHOTOS } from '../photos/EventPhotos';

const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export interface EntrySubmission { eventType: string; time: string; payload: Record<string, unknown>; photos?: File[] }

/**
 * Form for one category in a bottom sheet. Values start from the category defaults,
 * or from `initial` (for example values suggested by AI), and nothing is saved until submit.
 */
export const EntrySheet: React.FC<{
  category: EntryCategory | null;
  childName: string;
  initial?: Values & { time?: string; note?: string };
  onClose: () => void;
  onSubmit: (s: EntrySubmission) => Promise<void>;
}> = ({ category, childName, initial, onClose, onSubmit }) => {
  const [values, setValues] = useState<Values>({});
  const [time, setTime] = useState(nowHHMM());
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);

  useEffect(() => {
    if (!category) return;
    setValues({ ...category.defaults, ...(initial || {}) });
    setTime(initial?.time || nowHHMM());
    setNote(initial?.note || '');
    setErrors({});
    setSubmitError(null);
    setPhotos([]);
  }, [category, initial]);

  if (!category) return null;
  const set = (k: string, v: string) => { setValues((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: '' })); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = validate(category, values);
    if (!time) found.time = '請選擇時間';
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const payload = category.payload(values, time);
    if (category.note && note.trim()) payload.note = note.trim();
    setSaving(true);
    setSubmitError(null);
    try {
      await onSubmit({ eventType: category.eventType(values), time, payload, photos });
    } catch (err) {
      setSubmitError((err as Error).message || '儲存失敗，請再試一次');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open
      onClose={onClose}
      icon={<CareIcon name={CATEGORY_STICKER[category.key] || 'journal'} size={44} />}
      title={<>{category.label}<span className="text-ink-3 text-[15px] ml-2">{childName}</span></>}
      footer={<Button type="submit" form="entry-form" size="lg" block loading={saving}>儲存紀錄</Button>}
    >
      <form id="entry-form" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className="divide-y divide-rule border-t border-rule">
          <Row label="時間" error={errors.time}>
            {(id) => <TextInput id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} className="text-[18px] max-w-[10rem]" />}
          </Row>
          {category.fields.map((f) => (
            <Row key={f.key} label={f.label} optional={f.kind === 'number' && f.optional} stacked={isWide(f)} error={errors[f.key]}>
              {(id) => {
                const v = values[f.key] ?? '';
                switch (f.kind) {
                  case 'choice': return <ChoiceChips label={f.label} value={v} options={f.options} columns={f.columns} onChange={(x) => set(f.key, x)} />;
                  case 'number': return <NumberStepper id={id} value={v} onChange={(x) => set(f.key, x)} step={f.step} min={f.min} max={f.max} unit={f.unit} decimals={f.decimals} />;
                  case 'text': return <TextInput id={id} value={v} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} aria-invalid={Boolean(errors[f.key])} />;
                  case 'textarea': return <TextArea id={id} value={v} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} aria-invalid={Boolean(errors[f.key])} />;
                }
              }}
            </Row>
          ))}
          {category.note && (
            <Row label="備註" optional stacked>
              {(id) => <TextArea id={id} value={note} rows={2} maxLength={500} placeholder="想補充的細節" onChange={(e) => setNote(e.target.value)} />}
            </Row>
          )}
          {category.note && (
            <Row label="照片" optional stacked>
              {() => <PickPhotos files={photos} onChange={setPhotos} />}
            </Row>
          )}
        </div>
        {submitError && <InlineAlert tone="error" title="還沒儲存">{submitError}。填寫內容已保留，可以直接再按一次儲存。</InlineAlert>}
      </form>
    </BottomSheet>
  );
};

/** Photos chosen before the record exists: shown from the phone, sent once the record is saved. */
const PickPhotos: React.FC<{ files: File[]; onChange: (f: File[]) => void }> = ({ files, onChange }) => {
  const input = useRef<HTMLInputElement>(null);
  const urls = useMemo(() => files.map((f) => (typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : '')), [files]);
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);
  return (
    <ul className="flex flex-wrap gap-2" aria-label="要附上的照片">
      {files.map((_, i) => (
        <li key={i} className="relative w-[72px] h-[72px] rounded-[14px] overflow-hidden bg-well border border-rule">
          {urls[i] && <img src={urls[i]} alt={`要附上的第 ${i + 1} 張照片`} className="w-full h-full object-cover" />}
          <button type="button" aria-label={`拿掉第 ${i + 1} 張`} onClick={() => onChange(files.filter((_, j) => j !== i))}
            className="absolute top-1 right-1 w-7 h-7 rounded-full bg-ink/70 text-paper inline-flex items-center justify-center"><Icon name="close" size={18} /></button>
        </li>
      ))}
      {files.length < MAX_EVENT_PHOTOS && (
        <li>
          <button type="button" onClick={() => input.current?.click()}
            className="w-[72px] h-[72px] rounded-[14px] flex flex-col items-center justify-center gap-0.5 bg-paper border-2 border-dashed border-rule text-ink-2 text-[13px]">
            <Icon name="add_a_photo" size={24} />加照片
          </button>
          <input ref={input} type="file" accept="image/*" multiple hidden aria-label="選照片"
            onChange={(e) => { const more = Array.from(e.target.files || []); e.target.value = ''; onChange([...files, ...more].slice(0, MAX_EVENT_PHOTOS)); }} />
        </li>
      )}
    </ul>
  );
};

/** Free text and choices with many options get the full width under their label. */
const isWide = (f: FieldDef) =>
  f.kind === 'textarea' || (f.kind === 'choice' && (f.columns === 4 || (f.columns !== 2 && f.options.length > 3)));

/**
 * One line of the form, like a line on a paper sheet: the label in a narrow left column
 * and the answer beside it. Long free text goes under its label instead.
 */
const Row: React.FC<{
  label: string;
  optional?: boolean;
  stacked?: boolean;
  error?: string;
  children: (id: string) => React.ReactNode;
}> = ({ label, optional, stacked, error, children }) => {
  const id = useId();
  return (
    <div className={cx('py-3 grid gap-x-3 gap-y-2', stacked ? 'grid-cols-1' : 'grid-cols-[4.5rem_1fr] items-center')}>
      <div className={cx('flex gap-x-2', stacked ? 'items-baseline' : 'flex-col')}>
        <label htmlFor={id} className="text-[15px] text-ink-2">{label}</label>
        {optional && <span className="text-[13px] text-ink-3">選填</span>}
      </div>
      <div className="min-w-0">{children(id)}</div>
      {error && <p className={cx('text-[14px] text-accent', !stacked && 'col-start-2')} role="alert">{error}</p>}
    </div>
  );
};

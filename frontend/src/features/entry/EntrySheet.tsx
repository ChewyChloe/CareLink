import React, { useEffect, useState } from 'react';
import { BottomSheet, Button, ChoiceChips, Field, IconBadge, InlineAlert, NumberStepper, TextArea, TextInput } from '../../components/ui';
import { EntryCategory, Values, validate } from './categories';

const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export interface EntrySubmission { eventType: string; time: string; payload: Record<string, unknown> }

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

  useEffect(() => {
    if (!category) return;
    setValues({ ...category.defaults, ...(initial || {}) });
    setTime(initial?.time || nowHHMM());
    setNote(initial?.note || '');
    setErrors({});
    setSubmitError(null);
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
      await onSubmit({ eventType: category.eventType(values), time, payload });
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
      title={<>{category.label}<span className="text-on-surface-variant text-[14px] ml-2">{childName}</span></>}
      icon={<IconBadge icon={category.icon} tone={category.tone} />}
      footer={<Button type="submit" form="entry-form" size="lg" block loading={saving} icon="check">儲存紀錄</Button>}
    >
      <form id="entry-form" onSubmit={submit} className="flex flex-col gap-5 pt-2" noValidate>
        <Field label="時間" error={errors.time}>
          {(id) => <TextInput id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} className="text-[18px]" />}
        </Field>
        {category.fields.map((f) => (
          <Field key={f.key} label={f.label + (f.kind === 'number' && f.optional ? '（選填）' : '')} error={errors[f.key]}>
            {(id) => {
              const v = values[f.key] ?? '';
              switch (f.kind) {
                case 'choice': return <ChoiceChips label={f.label} value={v} options={f.options} columns={f.columns} onChange={(x) => set(f.key, x)} />;
                case 'number': return <NumberStepper id={id} value={v} onChange={(x) => set(f.key, x)} step={f.step} min={f.min} max={f.max} unit={f.unit} decimals={f.decimals} />;
                case 'text': return <TextInput id={id} value={v} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} aria-invalid={Boolean(errors[f.key])} />;
                case 'textarea': return <TextArea id={id} value={v} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} aria-invalid={Boolean(errors[f.key])} />;
              }
            }}
          </Field>
        ))}
        {category.note && (
          <Field label="備註（選填）">
            {(id) => <TextArea id={id} value={note} rows={2} maxLength={500} placeholder="想補充的細節" onChange={(e) => setNote(e.target.value)} />}
          </Field>
        )}
        {submitError && <InlineAlert tone="error" title="還沒儲存">{submitError}。填寫內容已保留，可以直接再按一次儲存。</InlineAlert>}
      </form>
    </BottomSheet>
  );
};

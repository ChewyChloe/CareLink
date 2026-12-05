import React, { useEffect, useRef, useState } from 'react';
import { Button, Card, ChoiceChips, Icon, InlineAlert, SectionTitle, Skeleton, TextArea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { cx } from '../../lib/cx';
import type { GuardianNote } from './types';

const TYPES = [
  { value: 'COMMENT', label: '一般留言', icon: 'chat' },
  { value: 'PICKUP_NOTE', label: '接送叮嚀', icon: 'directions_walk' },
] as const;
type NoteType = (typeof TYPES)[number]['value'];
const typeLabel = (t: string) => TYPES.find((x) => x.value === t)?.label || '留言';

const QUICK = ['謝謝老師照顧！', '今天會晚一點接', '已放備用衣物在包包', '晚餐前請不要再喝奶'];

const when = (iso: string) =>
  new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

/**
 * Parent ↔ caregiver notes for this child. Text is cleared only after the server returns
 * a record we can verify (same child, same author); any failure keeps the original text.
 */
export const CommentsSection: React.FC<{ childId: string; userId?: string; canComment: boolean; isPreview: boolean }> = ({ childId, userId, canComment, isPreview }) => {
  const [text, setText] = useState('');
  const [type, setType] = useState<NoteType>('COMMENT');
  const [notes, setNotes] = useState<GuardianNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const active = useRef(childId);
  active.current = childId;

  useEffect(() => {
    setNotes([]); setFeedback(''); setSaveError(''); setLoadError(''); setText('');
    if (!childId || isPreview) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    api<GuardianNote[]>(`/api/children/${childId}/instructions`)
      .then((data) => { if (!cancelled) setNotes((Array.isArray(data) ? data : []).filter((n) => !n.revoked_at)); })
      .catch((e) => { if (!cancelled) setLoadError(e instanceof ApiError && e.status === 401 ? '請重新登入後查看留言' : '留言載入失敗'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [childId, isPreview]);

  const save = async () => {
    if (!canComment || !text.trim() || saving) return;
    const forChild = childId;
    setSaving(true); setSaveError(''); setFeedback('');
    try {
      let saved: GuardianNote;
      try {
        saved = await api<GuardianNote>(`/api/children/${forChild}/instructions`, { method: 'POST', body: { instruction_type: type, content: text.trim() } });
      } catch (e) {
        throw new Error(e instanceof ApiError && e.status === 401 ? '請重新登入；原文已保留' : '留言保存失敗；原文已保留');
      }
      if (active.current !== forChild) return;
      if (!saved?.id || saved.child_id !== forChild || !saved.created_at || saved.author_user_id !== userId) throw new Error('無法核對保存結果；原文已保留');
      setNotes((old) => [saved, ...old.filter((n) => n.id !== saved.id)]);
      setText('');
      setFeedback('已保存留言，保母打開這一頁就能看到。');
    } catch (e) {
      if (active.current === forChild) setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const insert = (q: string) => { setText((t) => (t.trim() ? `${t.trimEnd()} ${q}` : q)); setFeedback(''); };

  const hint = isPreview
    ? '合成預覽不提供留言保存。'
    : !canComment
      ? '只有家長可以在這裡留言，保母可以閱讀。'
      : '保存成功後才會清空文字；這裡不代表 LINE 已送達或保母已讀。';

  return (
    <Card as="section" aria-labelledby="comments-title" className="flex flex-col gap-4">
      <div id="comments-title"><SectionTitle title="家長留言" subtitle="給保母的話與接送叮嚀，雙方都看得到" /></div>

      {loading ? (
        <div className="flex flex-col gap-2" role="status"><span className="sr-only">留言載入中…</span><Skeleton className="h-16" /></div>
      ) : loadError ? (
        <InlineAlert tone="error">{loadError}</InlineAlert>
      ) : notes.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-2xl bg-surface-container-low p-3">
              <p className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
                <Icon name={n.instruction_type === 'PICKUP_NOTE' ? 'directions_walk' : 'chat'} size={14} />
                {typeLabel(n.instruction_type)} · {n.author_user_id === userId ? '你' : '家長'} · {when(n.created_at)}
              </p>
              <p className="mt-1 text-[15px] leading-relaxed text-on-surface whitespace-pre-wrap break-words">{n.content}</p>
            </li>
          ))}
        </ul>
      ) : !isPreview ? (
        <p className="text-[14px] text-on-surface-variant">還沒有留言。</p>
      ) : null}

      <div className={cx('flex flex-col gap-3', notes.length > 0 && 'pt-3 border-t border-surface-container-high')}>
        {canComment && <ChoiceChips label="留言類型" columns={2} value={type} options={TYPES.map((t) => ({ ...t }))} onChange={setType} />}
        <TextArea
          aria-label="留言內容"
          disabled={!canComment || saving}
          maxLength={2000}
          value={text}
          onChange={(e) => { setText(e.target.value); setFeedback(''); }}
          placeholder={canComment ? '例：今晚 18:00 由爸爸接回' : isPreview ? '預覽模式無法留言' : '只有家長可以留言'}
        />
        {canComment && (
          <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-0.5" aria-label="快速插入">
            {QUICK.map((q) => (
              <button key={q} type="button" onClick={() => insert(q)} disabled={saving} className="shrink-0 h-9 px-3 rounded-full border border-outline-variant text-[13px] text-on-surface bg-surface-container-lowest hover:bg-surface-container-low">
                {q}
              </button>
            ))}
          </div>
        )}
        {saveError && <InlineAlert tone="error">{saveError}</InlineAlert>}
        {feedback && <InlineAlert tone="success">{feedback}</InlineAlert>}
        <div className="flex items-center gap-3">
          <p className="flex-1 text-[12px] leading-relaxed text-outline">{hint}</p>
          <Button icon={isPreview ? 'lock' : 'send'} loading={saving} disabled={!canComment || saving || !text.trim()} onClick={save}>
            {isPreview ? '預覽不可保存' : saving ? '保存中…' : '保存留言'}
          </Button>
        </div>
      </div>
    </Card>
  );
};

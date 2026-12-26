import React, { useEffect, useRef, useState } from 'react';
import { Button, CareIcon, ChoiceChips, InlineAlert, Skeleton, TextArea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import type { GuardianNote } from './types';

const TYPES = [
  { value: 'COMMENT', label: '留言' },
  { value: 'PICKUP_NOTE', label: '接送叮嚀' },
] as const;
type NoteType = (typeof TYPES)[number]['value'];
const typeLabel = (t: string) => TYPES.find((x) => x.value === t)?.label || '留言';

const QUICK = ['謝謝照顧', '今天會晚一點接', '已放備用衣物在包包', '晚餐前請不要再喝奶'];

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
      if (!saved?.id || saved.child_id !== forChild || !saved.created_at || saved.author_user_id !== userId) throw new Error('無法確認留言是否儲存成功，你填寫的內容已保留');
      setNotes((old) => [saved, ...old.filter((n) => n.id !== saved.id)]);
      setText('');
      setFeedback('留言已儲存，保母打開這一頁就能看到');
    } catch (e) {
      if (active.current === forChild) setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const insert = (q: string) => { setText((t) => (t.trim() ? `${t.trimEnd()} ${q}` : q)); setFeedback(''); };

  const hint = isPreview
    ? '合成預覽不提供留言保存'
    : !canComment
      ? '只有家長可以在這裡留言，保母可以閱讀'
      : '儲存成功後才會清空文字，但不代表 LINE 已送達或保母已讀';

  const [latest, ...older] = notes;
  const who = (n: GuardianNote) => (n.author_user_id === userId ? '你' : '家長');

  return (
    <section aria-labelledby="comments-title" className="rounded-card bg-well px-4 py-4 flex flex-col gap-3">
      <div className="flex items-center gap-4">
        <CareIcon name="message" size={64} />
        <span className="w-px self-stretch bg-rule" aria-hidden />
        <div className="min-w-0 flex-1">
          {loading ? (
            <div role="status"><span className="sr-only">留言載入中…</span><Skeleton className="h-12" /></div>
          ) : latest ? (
            <>
              <h2 id="comments-title" className="text-[19px] text-ink font-heavy">{who(latest)}・{typeLabel(latest.instruction_type)}</h2>
              <p className="text-[16px] leading-relaxed text-ink whitespace-pre-wrap break-words">{latest.content}</p>
              <p className="text-[13px] text-ink-3">{when(latest.created_at)}</p>
            </>
          ) : (
            <>
              <h2 id="comments-title" className="text-[19px] text-ink font-heavy">給保母的話</h2>
              {!isPreview && !loadError && <p className="text-[14px] text-ink-2">還沒有留言</p>}
            </>
          )}
        </div>
      </div>

      {loadError && <InlineAlert tone="error">{loadError}</InlineAlert>}
      {older.length > 0 && (
        <ul className="flex flex-col border-t border-rule">
          {older.map((n) => (
            <li key={n.id} className="py-2.5 border-b border-rule">
              <p className="text-[15px] leading-relaxed text-ink whitespace-pre-wrap break-words">{n.content}</p>
              <p className="mt-0.5 text-[13px] text-ink-3">{who(n)}寫的{typeLabel(n.instruction_type)}，{when(n.created_at)}</p>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-3">
        {canComment && <ChoiceChips label="留言類型" columns={2} value={type} options={TYPES.map((t) => ({ ...t }))} onChange={setType} />}
        <TextArea
          aria-label="留言內容"
          rows={2}
          disabled={!canComment || saving}
          maxLength={2000}
          value={text}
          onChange={(e) => { setText(e.target.value); setFeedback(''); }}
          placeholder={canComment ? '寫給保母的話…' : isPreview ? '預覽模式無法留言' : '只有家長可以留言'}
          className="rounded-[26px] px-5"
        />
        {canComment && (
          <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-0.5" aria-label="快速插入">
            {QUICK.map((q) => (
              <button key={q} type="button" onClick={() => insert(q)} disabled={saving} className="shrink-0 h-9 px-3.5 rounded-full text-[14px] text-ink-2 bg-paper-raised hover:bg-well-2">
                {q}
              </button>
            ))}
          </div>
        )}
        {saveError && <InlineAlert tone="error">{saveError}</InlineAlert>}
        {feedback && <InlineAlert tone="success">{feedback}</InlineAlert>}
        <div className="flex items-center gap-3">
          <p className="flex-1 text-[13px] leading-relaxed text-ink-3">{hint}</p>
          <Button loading={saving} disabled={!canComment || saving || !text.trim()} onClick={save}>
            {isPreview ? '預覽不可保存' : saving ? '保存中…' : '保存留言'}
          </Button>
        </div>
      </div>
    </section>
  );
};

import { useState } from 'react';
import { Button, Card, CareIcon, ChildTabs, ChoiceChips, EmptyState, ErrorState, InlineAlert, LoadingState, Page, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useMyChild } from '../lib/useMyChild';

type Answer = 'YES' | 'NOT_YET' | 'UNSURE';
interface Question { key: string; area: string; text: string; caregiver: Answer | null; parent: Answer | null }
interface Stage { stage: number; window: string; questions: Question[] }
export interface Development {
  side: 'CAREGIVER' | 'PARENT';
  months: number | null;
  stage: Stage | null;
  next: { window: string; from: number } | null;
  earlier: Stage[];
  disclaimer: string;
  bring: string;
  answers: Record<Answer, string>;
}

const ageText = (m: number) => (m < 12 ? `${m} 個月` : `${Math.floor(m / 12)} 歲${m % 12 ? ` ${m % 12} 個月` : ''}`);

/** The answers as plain text, to show or send to the doctor. */
export function summaryText(name: string, months: number | null, s: Stage, d: Pick<Development, 'answers' | 'disclaimer'>) {
  const say = (a: Answer | null) => (a ? d.answers[a] : '未填寫');
  return [
    `${name}的發展觀察（${s.window}）${months === null ? '' : `，目前 ${ageText(months)}`}`,
    ...s.questions.map((q, i) => `${i + 1}. ${q.text}\n   保母：${say(q.caregiver)}　家長：${say(q.parent)}`),
    d.disclaimer,
  ].join('\n');
}

/**
 * A few things to watch for at the age of each free developmental screening. The caregiver answers
 * for the daytime, the parents for home; both answers go with the child to the check-up.
 */
export function DevelopmentPage() {
  const { user, login, kids, child, select } = useMyChild();
  const toast = useToast();
  const dev = useApi<Development>(child ? `/api/children/${child.id}/development` : null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);

  async function answer(stage: number, question: string, value: Answer) {
    if (!child || saving) return;
    setSaving(true); setError('');
    try { dev.setData(await api<Development>(`/api/children/${child.id}/development`, { method: 'PUT', body: { stage, question, answer: value } })); }
    catch (e) { setError(`沒有記下來：${(e as Error).message}`); }
    finally { setSaving(false); }
  }

  const list = (d: Development, s: Stage, editable: boolean) => (
    <ul className="flex flex-col gap-3">
      {s.questions.map((q) => {
        const mine = d.side === 'CAREGIVER' ? q.caregiver : q.parent;
        const theirs = d.side === 'CAREGIVER' ? q.parent : q.caregiver;
        const other = d.side === 'CAREGIVER' ? '家長' : '保母';
        return (
          <li key={q.key} className="rounded-[20px] bg-paper-raised border border-rule p-4 flex flex-col gap-3">
            <div>
              <p className="text-[14px] text-ink-2">{q.area}</p>
              <p className="text-[18px] leading-7 text-ink">{q.text}</p>
            </div>
            {editable
              ? <ChoiceChips<Answer | ''> label={q.text} value={mine || ''} onChange={(v) => v && answer(s.stage, q.key, v)} options={(Object.keys(d.answers) as Answer[]).map((a) => ({ value: a, label: d.answers[a] }))} />
              : <p className="text-[16px] text-ink">你：{mine ? d.answers[mine] : '沒有填寫'}</p>}
            <p className="text-[15px] text-ink-2">{other}：{theirs ? d.answers[theirs] : '還沒填寫'}</p>
          </li>
        );
      })}
    </ul>
  );

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有寶寶" description="有寶寶之後，到了健檢的月齡會在這裡和 LINE 上問幾個小問題" />;
    if (dev.error && !dev.data) return <ErrorState message={`載入失敗：${dev.error.message}`} onRetry={dev.reload} />;
    const d = dev.data;
    if (!d) return <LoadingState label="載入發展小問題" rows={3} />;
    if (d.months === null) return <EmptyState icon="cake" title="還沒有填寫生日" description={child.caregiver ? '到首頁最下方的「寶寶資料」填寫生日，就會依月齡出現問題' : '請保母在「寶寶資料」填寫生日，就會依月齡出現問題'} />;
    const s = d.stage;
    const mine = (q: Question) => (d.side === 'CAREGIVER' ? q.caregiver : q.parent);
    const done = s ? s.questions.filter(mine).length : 0;
    return (
      <>
        <section className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
          <div className="flex-1">
            <h2 className="text-[24px] leading-8 text-ink font-heavy">{child.name} {ageText(d.months)}</h2>
            <p className="text-[15px] leading-6 text-ink-2 mt-1">
              {s ? `${s.window}可以做一次免費的發展篩檢。先想想平常看到的樣子，帶去問醫師`
                : d.next ? `滿 ${ageText(d.next.from)}後，會在 LINE 問幾個小問題` : '免費的發展篩檢到 7 歲為止'}
            </p>
          </div>
          <CareIcon name="growth" size={84} />
        </section>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {s && (
          <section aria-label="這個月齡的小問題" className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[21px] text-ink font-heavy">{d.side === 'CAREGIVER' ? '白天在你這裡' : '在家的時候'}</h2>
              <span className="text-[15px] text-ink-2">{done === s.questions.length ? '已全部填寫' : `已填寫 ${done} / ${s.questions.length}`}</span>
            </div>
            {list(d, s, true)}
          </section>
        )}
        {s && (
          <Card className="flex flex-col gap-3">
            <h2 className="text-[21px] text-ink font-heavy">帶去健檢</h2>
            <p className="text-[16px] leading-7 text-ink">把保母和家長的觀察整理成一段文字，可以貼到 LINE 或給醫師看。記得帶{d.bring}</p>
            <Button variant="outline" block disabled={!s.questions.some((q) => q.caregiver || q.parent)} onClick={async () => {
              try { await navigator.clipboard.writeText(summaryText(child.name, d.months, s, d)); toast('已複製觀察摘要'); }
              catch { toast('這支手機不能自動複製，請直接給醫師看這一頁', 'error'); }
            }}>複製觀察摘要</Button>
          </Card>
        )}
        {d.earlier.length > 0 && (
          <section className="flex flex-col gap-3">
            <Button variant="tonal" block aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? '收起以前的觀察' : '查看以前的觀察'}</Button>
            {open && d.earlier.map((e) => <div key={e.stage} className="flex flex-col gap-3"><h3 className="text-[18px] text-ink font-medium-ink">{e.window}</h3>{list(d, e, false)}</div>)}
          </section>
        )}
        <p className="text-[14px] leading-6 text-ink-2">{d.disclaimer}</p>
      </>
    );
  };

  return (
    <Page title="發展小問題" back="/children" plainBack headerExtra={kids.length > 1 ? <ChildTabs items={kids} value={child?.id} onChange={select} /> : undefined}>
      {body()}
    </Page>
  );
}

import { useState } from 'react';
import { BottomSheet, Button, CareIcon, ChildTabs, ChoiceChips, EmptyState, ErrorState, Field, InlineAlert, LoadingState, Page, TextInput, useToast } from '../components/ui';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { useApi } from '../lib/useApi';
import { useMyChild } from '../lib/useMyChild';

type Mark = 'OK' | 'WATCH' | 'AVOID';
export interface FoodItem {
  food: string; first_on: string; last_on: string; times: number; allergen: boolean;
  status: Mark | 'NEW' | 'TRIED';
  reaction: { on: string; text: string } | null;
  marked: { status: Mark; note: string | null } | null;
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const GROUPS: Array<{ title: string; hint: string; has: FoodItem['status'][]; tone: string }> = [
  { title: '先不要吃', hint: '保母和家長標記的', has: ['AVOID'], tone: 'bg-accent-soft' },
  { title: '留意', hint: '吃完兩天內有記到疹子、吐或拉肚子，不一定是過敏', has: ['WATCH'], tone: 'bg-sun-soft' },
  { title: '剛開始試', hint: '還沒吃到 3 次', has: ['NEW'], tone: 'bg-sky-soft' },
  { title: '吃過沒事', hint: '吃 3 次以上，或標記可以吃', has: ['TRIED', 'OK'], tone: 'bg-ok-soft' },
];

/** Foods the child has tried, read from the meals recorded, with the ones to watch at the top. */
export function FoodsPage() {
  const { user, login, kids, child, select } = useMyChild();
  const toast = useToast();
  const res = useApi<{ foods: FoodItem[] }>(child ? `/api/children/${child.id}/foods` : null);
  const [edit, setEdit] = useState<{ food: string; fresh: boolean; status: Mark | ''; note: string; item?: FoodItem } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const open = (item: FoodItem) => { setError(''); setEdit({ food: item.food, fresh: false, status: item.marked?.status || '', note: item.marked?.note || '', item }); };
  async function save(status: Mark | null) {
    if (!child || !edit) return;
    setBusy(true); setError('');
    try {
      res.setData(await api<{ foods: FoodItem[] }>(`/api/children/${child.id}/foods`, { method: 'PUT', body: { food: edit.food.trim(), status, note: edit.note.trim() || undefined } }));
      toast(status ? `已記下：${edit.food.trim()}` : `已取消${edit.food}的標記`);
      setEdit(null);
    } catch (e) { setError(`沒有記下來：${(e as Error).message}`); } finally { setBusy(false); }
  }

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有寶寶" description="有寶寶之後，記下的副食品會自動整理在這裡" />;
    if (res.error && !res.data) return <ErrorState message={`載入失敗：${res.error.message}`} onRetry={res.reload} />;
    if (!res.data) return <LoadingState label="載入吃過的食物" rows={3} />;
    const foods = res.data.foods || [];
    return (
      <>
        <section className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
          <div className="flex-1">
            <h2 className="text-[24px] leading-8 text-ink font-heavy">{child.name}試過 {foods.filter((f) => f.times).length} 種食物</h2>
            <p className="text-[15px] leading-6 text-ink-2 mt-1">從副食品紀錄自動整理。點食物可以改標記，保母和家長看到同一份</p>
          </div>
          <CareIcon name="baby-food" size={84} />
        </section>
        <Button variant="tonal" block icon="add" onClick={() => { setError(''); setEdit({ food: '', fresh: true, status: 'AVOID', note: '' }); }}>自己加一種食物</Button>
        {foods.length === 0 && <EmptyState icon="restaurant" title="還沒有食物" description="記副食品時寫上內容，例如「南瓜粥半碗」，就會出現在這裡" />}
        {GROUPS.map((g) => {
          const list = foods.filter((f) => g.has.includes(f.status));
          if (!list.length) return null;
          return (
            <section key={g.title} aria-label={g.title} className="flex flex-col gap-2">
              <div>
                <h2 className="text-[21px] text-ink font-heavy">{g.title}<span className="ml-2 text-[15px] text-ink-2">{list.length} 種</span></h2>
                <p className="text-[14px] leading-6 text-ink-2">{g.hint}</p>
              </div>
              <ul className={cx(g.has.includes('WATCH') || g.has.includes('AVOID') ? 'flex flex-col gap-2' : 'flex flex-wrap gap-2')}>
                {list.map((f) => {
                  const wide = f.status === 'WATCH' || f.status === 'AVOID';
                  const said = [f.reaction && `${md(f.reaction.on)} 記了「${f.reaction.text}」`, f.marked?.note].filter(Boolean).join('。');
                  return (
                    <li key={f.food}>
                      <button type="button" onClick={() => open(f)} className={cx('text-left text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink', g.tone, wide ? 'w-full rounded-[18px] px-4 py-3' : 'h-12 rounded-full px-4 text-[17px]')}>
                        {wide ? (
                          <>
                            <span className="block text-[18px] font-medium-ink">{f.food}</span>
                            <span className="block text-[15px] leading-6 text-ink-2">{said || (f.times ? `吃過 ${f.times} 次` : '還沒吃過')}</span>
                          </>
                        ) : <>{f.food}{f.times > 0 && <span className="ml-1.5 text-[14px] text-ink-2">{f.times} 次</span>}</>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        <p className="text-[14px] leading-6 text-ink-2">這份清單只看紀錄的先後順序，不能判斷是不是過敏。臉腫、呼吸急促或一直吐，請馬上就醫</p>
      </>
    );
  };

  return (
    <Page title="副食品試吃" back="/children" plainBack headerExtra={kids.length > 1 ? <ChildTabs items={kids} value={child?.id} onChange={select} /> : undefined}>
      {body()}
      <BottomSheet open={Boolean(edit)} onClose={() => setEdit(null)} title={edit?.fresh ? '加一種食物' : edit?.food || ''}
        footer={edit && (
          <div className="flex flex-col gap-2">
            <Button block loading={busy} disabled={!edit.food.trim() || !edit.status} onClick={() => edit.status && save(edit.status)}>存起來</Button>
            {edit.item?.marked && <Button block variant="ghost" disabled={busy} onClick={() => save(null)}>取消標記，照紀錄判斷</Button>}
          </div>
        )}>
        {edit && (
          <div className="flex flex-col gap-4 pt-2">
            {edit.item && edit.item.times > 0 && (
              <p className="text-[16px] leading-7 text-ink-2">
                第一次 {md(edit.item.first_on)}，吃過 {edit.item.times} 次，最近 {md(edit.item.last_on)}{edit.item.allergen ? '。這是常見的過敏原之一' : ''}
              </p>
            )}
            {edit.fresh && <Field label="食物名稱">{(id) => <TextInput id={id} maxLength={20} placeholder="例如 花生" value={edit.food} onChange={(e) => setEdit({ ...edit, food: e.target.value })} />}</Field>}
            <ChoiceChips<Mark | ''> label="標記" value={edit.status} onChange={(status) => setEdit({ ...edit, status })}
              options={[{ value: 'OK', label: '可以吃' }, { value: 'WATCH', label: '留意' }, { value: 'AVOID', label: '先不要吃' }]} />
            <Field label="備註（可以不填）">{(id) => <TextInput id={id} maxLength={200} placeholder="例如 醫師說 1 歲後再試" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />}</Field>
            {error && <InlineAlert tone="error">{error}</InlineAlert>}
          </div>
        )}
      </BottomSheet>
    </Page>
  );
}

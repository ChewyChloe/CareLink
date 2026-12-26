import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, CareIcon, ChildTabs, ErrorState, EmptyState, Icon, InlineAlert, LoadingState, Page, useToast } from '../components/ui';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { useHandoffData } from '../features/handoff/useHandoffData';
import { DraftCard } from '../features/handoff/DraftCard';
import { DoneRow, TaskCard } from '../features/handoff/TaskCard';
import { CreateReminderSheet, NewReminder } from '../features/handoff/CreateReminderSheet';
import { RecommendationSheet } from '../features/handoff/RecommendationSheet';
import { DiaperStock } from '../features/handoff/DiaperStock';
import { SupplyReminder, itemTitle } from '../features/handoff/types';

interface Grant { id?: string; childId: string; childAlias?: string; role?: string }

/** Who acts on each open status, and the heading from the viewer's side. */
const GROUPS = [
  { status: 'PENDING', actor: 'GUARDIAN', mine: '請你準備', theirs: '等家長準備' },
  { status: 'PACKED', actor: 'CAREGIVER', mine: '請你確認收到', theirs: '等保母收到' },
] as const;

const Heading: React.FC<{ id: string; title: string; count: number }> = ({ id, title, count }) => (
  <div className="flex items-baseline justify-between gap-3">
    <h3 id={id} className="text-[18px] text-ink font-medium-ink">{title}</h3>
    <span className="text-[15px] text-ink-2">{count} 項</span>
  </div>
);

const LIST = 'rounded-[20px] bg-paper-raised border border-rule px-4 divide-y divide-rule';

/** Nothing to hand over: the clipboard and calendar stickers on a soft green blob, in a white card. */
const Quiet: React.FC<{ text: string }> = ({ text }) => (
  <div className="rounded-[24px] bg-paper-raised border border-rule px-6 pt-10 pb-12 flex flex-col items-center text-center gap-3">
    <div className="relative w-64 h-44" aria-hidden>
      <svg viewBox="0 0 260 170" className="absolute inset-0 w-full h-full text-ok-soft"><path fill="currentColor" d="M40 70C55 25 120 5 175 18s85 60 70 100-70 52-125 45S25 115 40 70z" /></svg>
      <CareIcon name="nav-handoff" size={130} className="absolute left-6 top-3" />
      <CareIcon name="calendar" size={110} className="absolute right-6 bottom-0" />
    </div>
    <p className="text-[22px] leading-8 text-ink font-heavy">目前沒有進行中的用品交接</p>
    <p className="text-[16px] leading-7 text-ink-2 max-w-[18rem]">{text}</p>
  </div>
);

export function HandoffPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const grants: Grant[] = user?.grants || [];
  const requested = params.get('child_id');
  const grant = requested ? grants.find((g) => g.childId === requested) : grants[0];
  const childId = grant?.childId;
  const childAlias = grant?.childAlias || '寶寶';
  const role = grant?.role;
  const isCaregiver = role === 'CAREGIVER';

  const data = useHandoffData(childId);
  const active = useRef(childId);
  active.current = childId;
  const [showCreate, setShowCreate] = useState(false);
  const [shopTask, setShopTask] = useState<Pick<SupplyReminder, 'id'> & Partial<SupplyReminder> | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => { setShowCreate(false); setShopTask(null); setShowHistory(false); setActionError(null); }, [childId]);

  // The shop button on a LINE card lands here with the item to open.
  const linked = params.get('action') === 'commerce' ? params.get('task_id') : null;
  useEffect(() => { if (linked && user) setShopTask({ id: linked }); }, [linked, user, childId]);
  const closeShop = () => {
    setShopTask(null);
    if (!linked) return;
    const p = new URLSearchParams(params); p.delete('action'); p.delete('task_id'); setParams(p, { replace: true });
  };

  const selectChild = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };

  /**
   * Runs a mutation only while the list on screen belongs to the selected child.
   * `done` is a toast for results the viewer cannot see on the page (someone was notified,
   * or the task moved into the collapsed history); null when the list change says it all.
   */
  const act = async (kind: 'draft' | 'task', id: string, path: string, done: string | null) => {
    const owned = kind === 'draft' ? data.drafts.some((d) => d.id === id) : data.reminders.some((r) => r.id === id);
    if (!childId || active.current !== childId || !data.ready || !owned) { setActionError('孩子的資料正在載入，請稍後再試'); return; }
    setActionError(null);
    try {
      await api(path, { method: 'POST' });
      if (done) toast(done);
      await data.refresh();
    } catch (e) {
      const msg = `操作失敗：${(e as Error).message || '請再試一次'}`;
      setActionError(msg);
      toast(msg, 'error');
    }
  };
  const nameOf = (id: string) => {
    const x = data.reminders.find((r) => r.id === id) || data.drafts.find((d) => d.id === id);
    return x ? itemTitle(x) : '用品';
  };

  const create = async ({ itemName, quantity, dueAt }: NewReminder) => {
    if (!childId || active.current !== childId || !data.ready) throw new Error('孩子的資料正在載入，請稍後再試');
    await api('/api/supply-reminders', {
      method: 'POST',
      body: { child_id: childId, item_name: itemName, quantity: quantity || undefined, due_at: new Date(dueAt).toISOString() },
    });
    setShowCreate(false);
    toast(`已建立${itemName}的提醒，到時間會用 LINE 通知家長`);
    await data.refresh();
  };

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入後才能查看用品交接" />;
    if (!childId) return <EmptyState icon="lock" title="無法查看這位孩子" description="你沒有這位孩子的權限，請向家長確認邀請" />;
    if (data.error) return <ErrorState message={data.error} onRetry={data.reload} />;
    if (!data.ready) return <LoadingState label="載入交接中" rows={3} />;

    const { drafts, reminders } = data;
    const activeTasks = reminders.filter((r) => r.status === 'PENDING' || r.status === 'PACKED');
    const finished = reminders.filter((r) => r.status !== 'PENDING' && r.status !== 'PACKED');
    const groups = [...GROUPS].sort((a, b) => Number(b.actor === role) - Number(a.actor === role));
    const myTasks = activeTasks.filter((t) => GROUPS.find((g) => g.status === t.status)?.actor === role);
    const myTurn = myTasks.length + (isCaregiver ? drafts.length : 0);
    // The one filled button on the page: the first thing waiting on this viewer.
    const primaryId = (isCaregiver && drafts[0]?.id) || myTasks[0]?.id;

    const draftSection = drafts.length > 0 && (
      <section aria-labelledby="drafts-h" className="flex flex-col gap-2">
        <Heading id="drafts-h" title={isCaregiver ? '需求' : '保母可能需要'} count={drafts.length} />
        <ul className={LIST}>
          {drafts.map((d) => (
            <DraftCard key={d.id} draft={d} canConfirm={isCaregiver} primary={d.id === primaryId}
              onConfirm={(id) => act('draft', id, `/api/supply-reminders/drafts/${id}/confirm`, null)}
              onCancel={(id) => act('draft', id, `/api/supply-reminders/drafts/${id}/cancel`, null)} />
          ))}
        </ul>
      </section>
    );

    return (
      <>
        <div className="flex items-center justify-between gap-3 -mb-2">
          <h2 className="text-[22px] text-ink font-heavy">用品交接</h2>
          {isCaregiver && <Button size="sm" variant="tonal" icon="add" onClick={() => setShowCreate(true)}>新增提醒</Button>}
        </div>
        {(activeTasks.length > 0 || drafts.length > 0) && (
          <p className={cx('text-[17px] leading-7 flex items-center gap-2', myTurn > 0 ? 'text-ink' : 'text-ink-2')}>
            {myTurn > 0 ? `${childAlias}有 ${myTurn} 項等你處理` : `${childAlias}有 ${activeTasks.length + drafts.length} 項交接還在進行`}
            {data.busy && <span className="w-4 h-4 rounded-full border-2 border-ink-3 border-t-transparent animate-spin" role="status" aria-label="更新中" />}
          </p>
        )}

        {actionError && <InlineAlert tone="error">{actionError}</InlineAlert>}

        <DiaperStock key={childId} childId={childId} caregiver={isCaregiver} />

        {isCaregiver && draftSection}

        {groups.map((g) => {
          const tasks = activeTasks.filter((t) => t.status === g.status);
          if (tasks.length === 0) return null;
          const mine = g.actor === role;
          const items = tasks.map((t) => (
            <TaskCard key={t.id} task={t} role={role} primary={t.id === primaryId} onShop={setShopTask}
              onPack={(id) => act('task', id, `/api/supply-reminders/${id}/pack`, `已通知保母${nameOf(id)}準備好了`)}
              onReceive={(id) => act('task', id, `/api/supply-reminders/${id}/receive`, `已確認收到${nameOf(id)}，移到交接紀錄`)}
              onCancel={(id) => act('task', id, `/api/supply-reminders/${id}/cancel`, `已取消${nameOf(id)}的提醒，不會再通知家長`)} />
          ));
          return (
            <section key={g.status} aria-labelledby={`g-${g.status}`} className="flex flex-col gap-2">
              <Heading id={`g-${g.status}`} title={mine ? g.mine : g.theirs} count={tasks.length} />
              {mine ? <div className="flex flex-col gap-3">{items}</div> : <ul className={LIST}>{items}</ul>}
            </section>
          );
        })}

        {!isCaregiver && draftSection}

        {activeTasks.length === 0 && drafts.length === 0 && (
          <Quiet text={isCaregiver ? '用品快用完時，按上方的「新增提醒」請家長準備' : '保母需要補用品時會列在這裡，也會用 LINE 通知你'} />
        )}

        {finished.length > 0 && (
          <section className="flex flex-col">
            <button type="button" aria-expanded={showHistory} aria-controls="handoff-history" onClick={() => setShowHistory((v) => !v)}
              className="w-full min-h-[48px] flex items-center gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent rounded-control">
              <span className="flex-1 text-[18px] text-ink font-medium-ink">交接紀錄</span>
              <span className="text-[14px] text-ink-3">{finished.length} 筆</span>
              <Icon name="expand_more" size={22} className={cx('text-ink-3 transition-transform', showHistory && 'rotate-180')} />
            </button>
            {showHistory && (
              <ul id="handoff-history" className={LIST}>
                {finished.map((t) => <DoneRow key={t.id} task={t} />)}
              </ul>
            )}
          </section>
        )}
      </>
    );
  };

  return (
    <Page
      title="交班"
      subtitle={childId && grants.length <= 1 ? childAlias : undefined}
      profile
      className="pt-5"
      headerExtra={grants.length > 1 ? (
        <ChildTabs items={grants.map((g) => ({ id: g.childId, name: g.childAlias || '寶寶' }))} value={childId} onChange={selectChild} className="pt-3" />
      ) : undefined}
    >
      {body()}
      {isCaregiver && <CreateReminderSheet open={showCreate} childName={childAlias} onClose={() => setShowCreate(false)} onSubmit={create} />}
      <RecommendationSheet task={shopTask} onClose={closeShop} />
    </Page>
  );
}

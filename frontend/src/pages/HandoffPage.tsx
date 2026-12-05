import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, ChildAvatar, EmptyState, ErrorState, Icon, InlineAlert, LoadingState, Page, SectionTitle, useToast } from '../components/ui';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { useHandoffData } from '../features/handoff/useHandoffData';
import { DraftCard } from '../features/handoff/DraftCard';
import { DoneRow, TaskCard } from '../features/handoff/TaskCard';
import { CreateReminderSheet, NewReminder } from '../features/handoff/CreateReminderSheet';
import { RecommendationSheet } from '../features/handoff/RecommendationSheet';
import { SupplyReminder, itemTitle } from '../features/handoff/types';

interface Grant { id?: string; childId: string; childAlias?: string; role?: string }

const GROUPS = [
  { status: 'PENDING', title: '等家長準備', actor: 'GUARDIAN' },
  { status: 'PACKED', title: '等保母收到', actor: 'CAREGIVER' },
] as const;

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
  const [shopTask, setShopTask] = useState<SupplyReminder | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => { setShowCreate(false); setShopTask(null); setShowHistory(false); setActionError(null); }, [childId]);

  const selectChild = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };

  /** Runs a mutation only while the list on screen belongs to the selected child. */
  const act = async (kind: 'draft' | 'task', id: string, path: string, done: string) => {
    const owned = kind === 'draft' ? data.drafts.some((d) => d.id === id) : data.reminders.some((r) => r.id === id);
    if (!childId || active.current !== childId || !data.ready || !owned) { setActionError('請等候目前孩子資料載入後再操作'); return; }
    setActionError(null);
    try {
      await api(path, { method: 'POST' });
      toast(done);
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
    if (!childId || active.current !== childId || !data.ready) throw new Error('請等候目前孩子資料載入後再操作');
    await api('/api/supply-reminders', {
      method: 'POST',
      body: { child_id: childId, item_name: itemName, quantity: quantity || undefined, due_at: new Date(dueAt).toISOString() },
    });
    setShowCreate(false);
    toast(`已建立提醒：${itemName}`);
    await data.refresh();
  };

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入後才能查看用品交接。" />;
    if (!childId) return <EmptyState icon="lock" title="無法查看這位孩子" description="未取得這位孩子的權限，請向家長確認邀請。" />;
    if (data.error) return <ErrorState message={data.error} onRetry={data.reload} />;
    if (!data.ready) return <LoadingState label="載入交接中" rows={3} />;

    const { drafts, reminders } = data;
    const activeTasks = reminders.filter((r) => r.status === 'PENDING' || r.status === 'PACKED');
    const finished = reminders.filter((r) => r.status !== 'PENDING' && r.status !== 'PACKED');
    const groups = [...GROUPS].sort((a, b) => Number(b.actor === role) - Number(a.actor === role));
    const myTurn = activeTasks.filter((t) => GROUPS.find((g) => g.status === t.status)?.actor === role).length
      + (isCaregiver ? drafts.length : 0);

    return (
      <>
        {(activeTasks.length > 0 || drafts.length > 0) && <Card className="flex items-center gap-3">
          <ChildAvatar name={childAlias} size={44} />
          <div className="flex-1 min-w-0">
            <p className="text-[13px] text-on-surface-variant">{childAlias} 的用品交接</p>
            <p className="text-[17px] text-on-surface">
              {myTurn > 0 ? `有 ${myTurn} 項等你處理` : `${activeTasks.length + drafts.length} 項交接進行中`}
            </p>
          </div>
          {data.busy && <span className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" role="status" aria-label="更新中" />}
        </Card>}

        {actionError && <InlineAlert tone="error">{actionError}</InlineAlert>}

        {drafts.length > 0 && (
          <section aria-labelledby="drafts-h" className="flex flex-col gap-3">
            <SectionTitle className="px-1" title={<span id="drafts-h">待確認 · {drafts.length}</span>}
              subtitle={isCaregiver ? 'AI 從訊息整理出的需求，確認後才會提醒家長' : 'AI 整理出的需求，保母確認後才會通知你'} />
            {drafts.map((d) => (
              <DraftCard key={d.id} draft={d} canConfirm={isCaregiver}
                onConfirm={(id) => act('draft', id, `/api/supply-reminders/drafts/${id}/confirm`, `已建立提醒：${nameOf(id)}`)}
                onCancel={(id) => act('draft', id, `/api/supply-reminders/drafts/${id}/cancel`, `已略過：${nameOf(id)}`)} />
            ))}
          </section>
        )}

        {groups.map((g) => {
          const tasks = activeTasks.filter((t) => t.status === g.status);
          if (tasks.length === 0) return null;
          return (
            <section key={g.status} aria-labelledby={`g-${g.status}`} className="flex flex-col gap-3">
              <SectionTitle className="px-1" title={<span id={`g-${g.status}`}>{g.title} · {tasks.length}</span>} />
              {tasks.map((t) => (
                <TaskCard key={t.id} task={t} role={role} onShop={setShopTask}
                  onPack={(id) => act('task', id, `/api/supply-reminders/${id}/pack`, `已通知保母：${nameOf(id)}準備好了`)}
                  onReceive={(id) => act('task', id, `/api/supply-reminders/${id}/receive`, `已確認收到：${nameOf(id)}`)} />
              ))}
            </section>
          );
        })}

        {activeTasks.length === 0 && drafts.length === 0 && (
          <Card>
            <EmptyState icon="inventory_2" title="目前沒有進行中的用品交接" className="py-6"
              description={isCaregiver ? '寶寶的用品快用完時，按右上角的按鈕提醒家長準備。' : '保母需要補用品時，會出現在這裡並用 LINE 通知你。'} />
          </Card>
        )}

        {finished.length > 0 && (
          <Card padded={false}>
            <button type="button" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}
              className="w-full min-h-[52px] px-4 flex items-center gap-3 text-left rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
              <Icon name="history" size={20} className="text-on-surface-variant" />
              <span className="flex-1 text-[15px] text-on-surface">交接紀錄</span>
              <span className="text-[13px] text-on-surface-variant">{finished.length} 筆</span>
              <Icon name="expand_more" size={22} className={cx('text-on-surface-variant transition-transform', showHistory && 'rotate-180')} />
            </button>
            {showHistory && (
              <ul className="px-4 pb-2 divide-y divide-surface-container-high border-t border-surface-container-high">
                {finished.map((t) => <DoneRow key={t.id} task={t} />)}
              </ul>
            )}
          </Card>
        )}

        <p className="flex items-start gap-1.5 text-[13px] text-on-surface-variant px-1">
          <Icon name="info" size={16} className="mt-0.5" />
          流程：保母提醒 → 家長準備好 → 保母確認收到。提醒時間到了會用 LINE 通知家長。
        </p>
      </>
    );
  };

  return (
    <Page
      title="交班"
      subtitle={childId ? `${childAlias} · 用品交接` : undefined}
      actions={isCaregiver && data.ready ? <Button size="sm" variant="tonal" icon="add" onClick={() => setShowCreate(true)}>新增提醒</Button> : undefined}
      headerExtra={grants.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1" role="tablist" aria-label="選擇孩子">
          {grants.map((g) => {
            const on = g.childId === childId;
            const name = g.childAlias || '寶寶';
            return (
              <button key={g.id || g.childId} role="tab" aria-selected={on} onClick={() => selectChild(g.childId)}
                className={cx('shrink-0 h-9 pl-1 pr-3.5 rounded-full flex items-center gap-2 text-[14px] border transition', on ? 'bg-primary-fixed border-primary text-on-primary-fixed-variant' : 'bg-surface-container-lowest border-surface-container-high text-on-surface')}>
                <ChildAvatar name={name} size={28} />{name}
              </button>
            );
          })}
        </div>
      ) : undefined}
    >
      {body()}
      {isCaregiver && <CreateReminderSheet open={showCreate} childName={childAlias} onClose={() => setShowCreate(false)} onSubmit={create} />}
      <RecommendationSheet task={shopTask} onClose={() => setShopTask(null)} />
    </Page>
  );
}

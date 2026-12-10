import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ChildTabs, EmptyState, ErrorState, LoadingState } from '../components/ui';
import { getTodayKey } from '../lib/calendar-utils';
import { useApi } from '../lib/useApi';
import { ChildToday } from '../features/home/ChildToday';
import { MoreLinks } from '../features/home/MoreLinks';
import { AddChildSheet } from '../features/home/AddChildSheet';
import { EditChildSheet } from '../features/home/EditChildSheet';
import { DEMO_OVERVIEW, OverviewResponse } from '../features/home/types';

const EMPTY_REMINDERS = { supplyTasks: [], plannedPickups: [] };

/** Home: one child's today. Several children switch with pills. */
export const ChildrenPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const { user, refreshMe } = useAuth();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const isPreview = !user && (params.get('preview') === 'true' || params.get('demo') === 'true');
  const overview = useApi<OverviewResponse>(isPreview ? null : '/api/children/overview');

  const data = isPreview ? DEMO_OVERVIEW : overview.data;
  const children = data?.children || [];
  const reminders = data?.reminders || EMPTY_REMINDERS;
  const child = children.find((c) => c.id === params.get('child_id')) || children[0];
  // The caregiver owns the children: they add them and invite the parents.
  const isCaregiver = Boolean(user?.grants?.some((g) => g.role === 'CAREGIVER')) || children.some((c) => c.role === 'CAREGIVER');
  const startAdding = isPreview ? undefined : () => setAdding(true);
  const added = async (id: string) => { setAdding(false); await refreshMe(); overview.reload(); pick(id); };
  const pick = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };
  // 我的 → 新增寶寶 lands here with ?add=1.
  useEffect(() => {
    if (params.get('add') !== '1' || !startAdding) return;
    setAdding(true);
    const p = new URLSearchParams(params); p.delete('add'); setParams(p, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const body = () => {
    if (!isPreview && overview.loading && !overview.data) return <LoadingState label="載入寶寶資料" rows={2} />;
    if (!isPreview && overview.error) return <ErrorState message={`寶寶資料載入失敗：${overview.error.message}`} onRetry={overview.reload} />;
    if (!child) {
      return (
        <>
          <EmptyState
            icon="child_care"
            title="還沒有連結的寶寶"
            description={isCaregiver
              ? '新增你照顧的寶寶，再到「照護邀請」傳連結給家長'
              : '保母新增寶寶後，會傳邀請連結給你。接受並由保母核對啟用後，寶寶就會出現在這裡。如果你是保母，請先新增寶寶'}
            action={startAdding && <Button onClick={startAdding}>我是保母，新增寶寶</Button>}
          />
          <MoreLinks showInvitations={isCaregiver} />
        </>
      );
    }
    return (
      <>
        <ChildToday
          key={child.id}
          child={child}
          reminders={reminders}
          todayKey={getTodayKey()}
          isPreview={isPreview}
          tabs={children.length > 1 || (isCaregiver && startAdding)
            ? <ChildTabs items={children.map((c) => ({ id: c.id, name: c.nickname }))} value={child.id} onChange={pick} onAdd={isCaregiver ? startAdding : undefined} />
            : undefined}
        />
        <MoreLinks showInvitations={isCaregiver} childQuery={`?child_id=${encodeURIComponent(child.id)}`} onAddChild={isCaregiver ? startAdding : undefined}
          onEditChild={child.role === 'CAREGIVER' && !isPreview ? () => setEditing(child.id) : undefined} />
      </>
    );
  };

  return (
    <div className="min-h-screen pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+28px)] md:pb-12">
      <main className="max-w-2xl mx-auto px-4 pt-[calc(env(safe-area-inset-top)+20px)] flex flex-col gap-6">{body()}</main>
      <AddChildSheet open={adding} onClose={() => setAdding(false)} onAdded={added} />
      <EditChildSheet childId={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); overview.reload(); await refreshMe?.(); }} />
    </div>
  );
};

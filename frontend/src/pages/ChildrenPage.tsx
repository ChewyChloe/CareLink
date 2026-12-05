import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ChildTabs, EmptyState, ErrorState, LoadingState } from '../components/ui';
import { getTodayKey } from '../lib/calendar-utils';
import { useApi } from '../lib/useApi';
import { ChildToday } from '../features/home/ChildToday';
import { MoreLinks } from '../features/home/MoreLinks';
import { DEMO_OVERVIEW, OverviewResponse } from '../features/home/types';

const EMPTY_REMINDERS = { supplyTasks: [], plannedPickups: [] };

/** Home: one child's today. Several children switch with pills. */
export const ChildrenPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const isPreview = !user && (params.get('preview') === 'true' || params.get('demo') === 'true');
  const overview = useApi<OverviewResponse>(isPreview ? null : '/api/children/overview');

  const data = isPreview ? DEMO_OVERVIEW : overview.data;
  const children = data?.children || [];
  const reminders = data?.reminders || EMPTY_REMINDERS;
  const child = children.find((c) => c.id === params.get('child_id')) || children[0];
  const isGuardian = isPreview || Boolean(user?.grants?.some((g) => g.role === 'GUARDIAN')) || children.some((c) => c.role === 'GUARDIAN');
  const pick = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };

  const body = () => {
    if (!isPreview && overview.loading && !overview.data) return <LoadingState label="載入寶寶資料" rows={2} />;
    if (!isPreview && overview.error) return <ErrorState message={`寶寶資料載入失敗：${overview.error.message}`} onRetry={overview.reload} />;
    if (!child) {
      return (
        <>
          <EmptyState
            icon="child_care"
            title="還沒有連結的寶寶"
            description={isGuardian ? '到「照護邀請」建立連結，邀請保母一起照顧。' : '請家長傳送照護邀請連結給你，接受並由家長啟用後，寶寶就會出現在這裡。'}
          />
          <MoreLinks showInvitations={isGuardian} />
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
          tabs={children.length > 1 ? <ChildTabs items={children.map((c) => ({ id: c.id, name: c.nickname }))} value={child.id} onChange={pick} /> : undefined}
        />
        <MoreLinks showInvitations={isGuardian} childQuery={`?child_id=${encodeURIComponent(child.id)}`} />
      </>
    );
  };

  return (
    <div className="min-h-screen pb-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom)+28px)] md:pb-12">
      <main className="max-w-2xl mx-auto px-4 pt-[calc(env(safe-area-inset-top)+20px)] flex flex-col gap-6">{body()}</main>
    </div>
  );
};

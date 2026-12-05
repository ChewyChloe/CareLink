import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, IconButton, LoadingState, Page } from '../components/ui';
import { useApi } from '../lib/useApi';
import { ChildCard } from '../features/home/ChildCard';
import { RemindersSection } from '../features/home/RemindersSection';
import { MoreLinks } from '../features/home/MoreLinks';
import { formatToday, greetingFor } from '../features/home/greeting';
import { DEMO_OVERVIEW, OverviewResponse } from '../features/home/types';

const EMPTY_REMINDERS = { supplyTasks: [], plannedPickups: [] };

export const ChildrenPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isPreview = !user && (searchParams.get('preview') === 'true' || searchParams.get('demo') === 'true');
  const overview = useApi<OverviewResponse>(isPreview ? null : '/api/children/overview');

  const now = useMemo(() => new Date(), []);
  const data = isPreview ? DEMO_OVERVIEW : overview.data;
  const children = data?.children || [];
  const reminders = data?.reminders || EMPTY_REMINDERS;
  const isGuardian = isPreview || Boolean(user?.grants?.some((g) => g.role === 'GUARDIAN')) || children.some((c) => c.role === 'GUARDIAN');

  const body = () => {
    if (!isPreview && overview.loading && !overview.data) return <LoadingState label="載入寶寶資料" rows={2} />;
    if (!isPreview && overview.error) return <ErrorState message={`寶寶資料載入失敗：${overview.error.message}`} onRetry={overview.reload} />;
    if (children.length === 0) {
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
        <div className="flex flex-col gap-3">
          {children.map((c) => <ChildCard key={c.id} child={c} />)}
        </div>
        <RemindersSection reminders={reminders} showChildName={children.length > 1} />
        <MoreLinks showInvitations={isGuardian} />
      </>
    );
  };

  const subtitle = `${formatToday(now)}${children.length > 0 ? `・${children.length} 位寶寶` : ''}`;
  return (
    <Page
      title={greetingFor(now)}
      subtitle={subtitle}
      actions={!isPreview && <IconButton icon="refresh" label="重新整理" onClick={overview.reload} disabled={overview.loading} />}
    >
      {body()}
    </Page>
  );
};

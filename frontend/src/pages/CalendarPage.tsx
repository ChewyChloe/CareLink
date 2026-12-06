import { useNavigate } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState, Page, Skeleton, StatCard, StatGrid } from '../components/ui';
import { MonthSummaryData } from '../lib/calendar-utils';
import { useApi } from '../lib/useApi';
import { InsightsHeaderExtra, ViewSwitch } from '../features/insights/InsightsHeader';
import { MonthGrid } from '../features/insights/MonthGrid';
import { monthTotals, previewMonthSummary } from '../features/insights/month';
import { isDemoChild, useInsights } from '../features/insights/useInsights';

export function CalendarPage() {
  const navigate = useNavigate();
  const ins = useInsights();
  const { child, month, isPreview } = ins;

  // The calendar API returns the day map directly: { 'YYYY-MM-DD': { confirmed_count, ... } }.
  const cal = useApi<MonthSummaryData>(!isPreview && child ? `/api/children/${child.id}/calendar?month=${month}` : null);
  const monthData: MonthSummaryData = isPreview
    ? previewMonthSummary(month, child?.id === 'demo_xm' ? 1 : 0)
    : cal.data || {};
  const totals = monthTotals(monthData, month);

  const openDay = (dateStr: string) => {
    const params = new URLSearchParams();
    params.set('date', dateStr);
    if (child && !isDemoChild(child.id)) params.set('child_id', child.id);
    if (isPreview) params.set('preview', 'true');
    navigate(`/timeline?${params.toString()}`);
  };

  const body = () => {
    if (ins.childrenLoading) return <LoadingState label="載入孩子資料" rows={3} />;
    if (ins.childrenError) return <ErrorState message={`孩子資料載入失敗：${ins.childrenError.message}`} onRetry={ins.reloadChildren} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有可以查看的孩子" description="建立或接受照護邀請後，月曆會顯示每天的紀錄。" />;
    if (!isPreview && cal.error) return <ErrorState message={`月曆資料載入失敗：${cal.error.message}`} onRetry={cal.reload} />;
    const loading = !isPreview && cal.loading;

    return (
      <>

        {loading ? (
          <StatGrid label="本月統計">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[84px]" />)}</StatGrid>
        ) : (
          <StatGrid label="本月統計">
            <StatCard tone="sun" icon="nav-handoff" value={totals.records} unit="筆" label="紀錄" />
            <StatCard tone="ok" icon="milk" value={totals.feeds} unit="次" label="喝奶" />
            <StatCard tone="sky" icon="sleep" value={totals.sleeps} unit="次" label="睡眠" />
            <StatCard tone="peach" icon="calendar" value={totals.days} unit="天" label="有紀錄的天數" />
          </StatGrid>
        )}

        <section aria-label="每日紀錄" className="flex flex-col gap-3">
          {loading ? (
            <div role="status" className="flex flex-col gap-2">
              <span className="sr-only">載入月曆…</span>
              <Skeleton className="h-80" />
            </div>
          ) : (
            <MonthGrid month={month} data={monthData} selectedDate={ins.selectedDate} onSelectDay={openDay} />
          )}
          <p className="text-[14px] leading-relaxed text-ink-2">
            {!loading && totals.records === 0 && '這個月還沒有已確認的紀錄。'}
            格子裡的數字是當天已確認的紀錄筆數，標「<span className="text-accent">交班</span>」的那天有交班還沒確認。點日期即可查看當天日誌。
          </p>
        </section>
      </>
    );
  };

  return (
    <Page
      title="月曆"
      subtitle={child ? [child.nickname, child.ageText].filter(Boolean).join('・') : undefined}
      profile
      sticky={false}
      className="pt-4"
      headerExtra={(
        <InsightsHeaderExtra
          list={ins.children}
          selectedId={child?.id}
          onSelect={ins.selectChild}
          month={month}
          currentMonth={ins.currentMonth}
          onMonth={ins.setMonth}
          showMonth={Boolean(child)}
          view={<ViewSwitch current="calendar" hrefFor={ins.hrefFor} />}
        />
      )}
    >
      {body()}
    </Page>
  );
}

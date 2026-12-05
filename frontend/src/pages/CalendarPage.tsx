import { useNavigate } from 'react-router-dom';
import { Card, EmptyState, ErrorState, InlineAlert, LoadingState, Page, Skeleton, StatTile } from '../components/ui';
import { MonthSummaryData } from '../lib/calendar-utils';
import { useApi } from '../lib/useApi';
import { InsightsHeaderExtra, ViewSwitch } from '../features/insights/InsightsHeader';
import { MonthGrid, MonthLegend } from '../features/insights/MonthGrid';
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
        {isPreview && (
          <InlineAlert tone="info" title="合成預覽資料">這些數字是示範用的假資料，不是真實紀錄。</InlineAlert>
        )}

        <section aria-label="本月統計" className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[76px]" />)
          ) : (
            <>
              <StatTile icon="edit_note" label="紀錄" value={totals.records} unit="筆" />
              <StatTile icon="water_drop" tone="secondary" label="喝奶" value={totals.feeds} unit="次" />
              <StatTile icon="bedtime" tone="tertiary" label="睡眠" value={totals.sleeps} unit="次" />
              <StatTile icon="event_available" tone="success" label="有紀錄的天數" value={totals.days} unit="天" />
            </>
          )}
        </section>

        <Card className="flex flex-col gap-3 px-2.5 sm:px-4">
          {loading ? (
            <div role="status" className="flex flex-col gap-2">
              <span className="sr-only">載入月曆…</span>
              <Skeleton className="h-6" />
              <Skeleton className="h-72" />
            </div>
          ) : (
            <MonthGrid month={month} data={monthData} selectedDate={ins.selectedDate} onSelectDay={openDay} />
          )}
          {!loading && totals.records === 0 && (
            <p className="text-[13px] text-on-surface-variant text-center px-2">這個月還沒有已確認的紀錄。</p>
          )}
          <div className="border-t border-surface-container-high pt-3 px-1.5">
            <MonthLegend />
          </div>
        </Card>
        <p className="text-[13px] text-on-surface-variant px-1">點日期可以查看當天的日誌。</p>
      </>
    );
  };

  return (
    <Page
      title="月曆"
      subtitle={child ? [child.nickname, child.ageText].filter(Boolean).join(' · ') : undefined}
      actions={<ViewSwitch current="calendar" hrefFor={ins.hrefFor} />}
      headerExtra={(
        <InsightsHeaderExtra
          list={ins.children}
          selectedId={child?.id}
          onSelect={ins.selectChild}
          month={month}
          currentMonth={ins.currentMonth}
          onMonth={ins.setMonth}
          showMonth={Boolean(child)}
        />
      )}
    >
      {body()}
    </Page>
  );
}

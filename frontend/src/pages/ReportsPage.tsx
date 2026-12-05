import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, EmptyState, ErrorState, Icon, InlineAlert, LoadingState, Page, SectionTitle, StatTile } from '../components/ui';
import { useApi } from '../lib/useApi';
import { InsightsHeaderExtra, ViewSwitch } from '../features/insights/InsightsHeader';
import { DailyBarChart } from '../features/insights/DailyBarChart';
import { GrowthList } from '../features/insights/GrowthList';
import { formatMinutes } from '../features/insights/month';
import { GrowthReportData, previewReport, toDayMap } from '../features/insights/report';
import { useInsights } from '../features/insights/useInsights';

const nf = new Intl.NumberFormat('zh-TW');
const quietEmpty = (text: string) => (
  <p className="py-6 text-center text-[14px] text-on-surface-variant bg-surface-container-low rounded-2xl">{text}</p>
);

export const ReportsPage: React.FC = () => {
  const navigate = useNavigate();
  const ins = useInsights();
  const { child, month, isPreview } = ins;

  const res = useApi<GrowthReportData>(!isPreview && child ? `/api/children/${child.id}/reports?month=${month}` : null);
  const report = isPreview ? previewReport(month, child?.id === 'demo_xm' ? 1 : 0) : res.data;

  const body = () => {
    if (ins.childrenLoading) return <LoadingState label="載入孩子資料" rows={3} />;
    if (ins.childrenError) return <ErrorState message={`孩子資料載入失敗：${ins.childrenError.message}`} onRetry={ins.reloadChildren} />;
    if (!child) return <EmptyState icon="child_care" title="還沒有可以查看的孩子" description="建立或接受照護邀請後，這裡會整理每個月的紀錄。" />;
    if (!isPreview && res.error) return <ErrorState message={`月報載入失敗：${res.error.message}`} onRetry={res.reload} />;
    if (!report || (!isPreview && res.loading)) return <LoadingState label="整理這個月的紀錄" rows={3} />;

    const milk = toDayMap(report.milk_trend, (r) => r.date, (r) => r.total_ml);
    const sleep = toDayMap(report.sleep_trend, (r) => r.date, (r) => r.total_minutes);
    const milkDays = Object.keys(milk).length;
    const sleepDays = Object.keys(sleep).length;
    const growth = report.growth_measurements || [];
    const monthLabel = `${Number(month.slice(5))} 月`;

    return (
      <>
        {isPreview && <InlineAlert tone="info" title="合成預覽資料">這些數字是示範用的假資料，不是真實紀錄。</InlineAlert>}

        {report.total_records === 0 ? (
          <Card>
            <EmptyState
              icon="event_busy"
              title={`${monthLabel}還沒有紀錄`}
              description="保母記錄喝奶、睡眠後，這裡會整理成每天的趨勢。"
              action={<Button variant="tonal" size="sm" icon="calendar_month" onClick={() => navigate(ins.hrefFor('calendar'))}>看月曆</Button>}
              className="py-6"
            />
          </Card>
        ) : (
          <>
            <section aria-label={`${monthLabel}統計`} className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <StatTile icon="edit_note" label="紀錄" value={nf.format(report.total_records)} unit="筆" />
              <StatTile icon="event_available" tone="success" label="有紀錄的天數" value={report.attendance_days} unit="天" />
              <StatTile icon="water_drop" tone="secondary" label="喝奶總量" value={nf.format(report.milk_total_volume_ml)} unit="ml" />
              <StatTile icon="bedtime" tone="tertiary" label="每段睡眠平均" value={report.nap_average_minutes > 0 ? formatMinutes(report.nap_average_minutes) : '—'} />
            </section>

            <Card as="section" className="flex flex-col gap-4">
              <SectionTitle
                title="每天喝奶量"
                subtitle={`共 ${report.milk_total_count} 次喝奶 · ${milkDays} 天有記錄奶量`}
              />
              {milkDays > 0
                ? <DailyBarChart month={month} values={milk} tone="secondary" format={(v) => `${nf.format(v)} ml`} label={`${monthLabel}每天喝奶量`} />
                : quietEmpty(report.milk_total_count > 0 ? `有 ${report.milk_total_count} 次喝奶，但沒有填寫奶量` : '這個月沒有喝奶紀錄')}
            </Card>

            <Card as="section" className="flex flex-col gap-4">
              <SectionTitle title="每天睡眠時間" subtitle={`${sleepDays} 天有睡眠紀錄`} />
              {sleepDays > 0
                ? <DailyBarChart month={month} values={sleep} tone="tertiary" format={formatMinutes} label={`${monthLabel}每天睡眠時間`} />
                : quietEmpty('這個月沒有睡眠紀錄')}
            </Card>
          </>
        )}

        <Card as="section" className="flex flex-col gap-4">
          <SectionTitle
            title="身高體重"
            subtitle="所有量測紀錄，不限本月"
            action={!isPreview && (
              <Link to={`/entry?child_id=${child.id}&tab=growth`} className="h-9 px-3 -mr-1 rounded-full inline-flex items-center gap-1 text-[14px] text-primary hover:bg-primary-fixed/40">
                <Icon name="add" size={18} />新增
              </Link>
            )}
          />
          {growth.length > 0 ? <GrowthList items={growth} /> : quietEmpty('還沒有身高、體重或頭圍紀錄')}
        </Card>

        <p className="flex gap-1.5 text-[12px] leading-relaxed text-on-surface-variant px-1">
          <Icon name="info" size={14} className="mt-0.5" />
          數字都來自托育現場的手動紀錄，不含生長曲線推算或醫療建議。
        </p>
      </>
    );
  };

  return (
    <Page
      title="月報"
      subtitle={child ? [child.nickname, child.ageText].filter(Boolean).join(' · ') : undefined}
      actions={<ViewSwitch current="reports" hrefFor={ins.hrefFor} />}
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
};

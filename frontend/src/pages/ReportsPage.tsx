import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, CareIcon, CareIconName, EmptyState, ErrorState, LoadingState, Page, StatCard, StatGrid } from '../components/ui';
import { useApi } from '../lib/useApi';
import { InsightsHeaderExtra, ViewSwitch } from '../features/insights/InsightsHeader';
import { DailyBarChart } from '../features/insights/DailyBarChart';
import { GrowthList, GrowthMeasurement } from '../features/insights/GrowthList';
import { LineChart, LinePoint } from '../features/insights/LineChart';
import { TrendsCard, TrendsData } from '../features/insights/TrendsCard';
import { formatMinutes } from '../features/insights/month';
import { GrowthReportData, previewReport, toDayMap } from '../features/insights/report';
import { useInsights } from '../features/insights/useInsights';

const nf = new Intl.NumberFormat('zh-TW');
const quiet = (text: string) => <p className="text-[15px] text-ink-2">{text}</p>;
const times = (v: number) => `${v} 次`;
const series = (rows: GrowthMeasurement[], key: 'height_cm' | 'weight_kg'): LinePoint[] => rows.filter((g) => typeof g[key] === 'number').map((g) => ({ at: g.occurred_at, value: g[key]! }));
const PREVIEW_TRENDS: TrendsData = { status: 'READY', days: 14, days_needed: 5, usual: { milk_ml: 600, sleep_min: 150, diapers: 5, bowel_every: 1 }, items: [] };
const hours = (m: number) => `${Math.round(m / 60)}小時`;

/** A chart in a white card with its sticker, title and a short note on the right. */
const ChartCard: React.FC<{ icon: CareIconName; title: string; note?: string; children: React.ReactNode }> = ({ icon, title, note, children }) => (
  <section aria-label={title} className="rounded-[20px] bg-paper-raised border border-rule px-3.5 py-4 flex flex-col gap-2">
    <div className="flex items-center gap-2.5">
      <CareIcon name={icon} size={50} />
      <h2 className="flex-1 text-[21px] text-ink font-heavy">{title}</h2>
      {note && <span className="text-[15px] text-ink-2">{note}</span>}
    </div>
    {children}
  </section>
);

/** Section heading with an optional ink-3 note and trailing link on the right. */
const Heading: React.FC<{ title: string; note?: React.ReactNode; action?: React.ReactNode }> = ({ title, note, action }) => (
  <div className="flex items-baseline justify-between gap-3">
    <h2 className="text-[21px] text-ink font-heavy">{title}</h2>
    {(note || action) && <div className="flex items-baseline gap-3 text-[14px] text-ink-3 tabular-nums">{note}{action}</div>}
  </div>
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
    if (!child) return <EmptyState icon="child_care" title="還沒有可以查看的孩子" description="建立或接受照護邀請後，這裡會整理每個月的紀錄" />;
    if (!isPreview && res.error) return <ErrorState message={`月報載入失敗：${res.error.message}`} onRetry={res.reload} />;
    if (!report || (!isPreview && res.loading)) return <LoadingState label="整理這個月的紀錄" rows={3} />;

    const milk = toDayMap(report.milk_trend, (r) => r.date, (r) => r.total_ml);
    const sleep = toDayMap(report.sleep_trend, (r) => r.date, (r) => r.total_minutes);
    const milkDays = Object.keys(milk).length;
    const sleepDays = Object.keys(sleep).length;
    const diapers = toDayMap(report.diaper_trend, (r) => r.date, (r) => r.diapers);
    const bowels = toDayMap(report.diaper_trend, (r) => r.date, (r) => r.bowels);
    const diaperDays = Object.values(diapers).filter(Boolean).length;
    const bowelDays = Object.values(bowels).filter(Boolean).length;
    const growth = report.growth_measurements || [];
    const height = series(growth, 'height_cm');
    const weight = series(growth, 'weight_kg');
    const monthLabel = `${Number(month.slice(5))} 月`;

    return (
      <>
        {month === ins.currentMonth && <TrendsCard childId={child.id} preview={isPreview ? PREVIEW_TRENDS : undefined} />}

        {report.total_records === 0 ? (
          <EmptyState
            icon="event_busy"
            title={`${monthLabel}還沒有紀錄`}
            description="保母記錄喝奶、睡眠後，這裡會整理成每天的趨勢"
            action={<Button variant="outline" size="sm" onClick={() => navigate(ins.hrefFor('calendar'))}>查看月曆</Button>}
            className="py-6"
          />
        ) : (
          <>
            <StatGrid label={`${monthLabel}統計`}>
              <StatCard tone="sun" icon="nav-handoff" value={nf.format(report.total_records)} unit="筆" label="紀錄" />
              <StatCard tone="ok" icon="calendar" value={report.attendance_days} unit="天" label="有紀錄的天數" />
              <StatCard icon="milk" value={nf.format(report.milk_total_volume_ml)} unit=" ml" label={`喝奶總量・共${report.milk_total_count}次`} />
              <StatCard
                tone="peach"
                icon="sleep"
                value={report.nap_average_minutes > 0 ? formatMinutes(report.nap_average_minutes).replace(/\s/g, '') : <span className="text-ink-3 text-[19px]">未記錄</span>}
                label="每段睡眠平均"
              />
            </StatGrid>

            <ChartCard icon="milk" title="每天喝奶量" note={milkDays > 0 ? `${milkDays}天有奶量` : undefined}>
              {milkDays > 0
                ? <DailyBarChart month={month} values={milk} format={(v) => `${nf.format(v)} ml`} label={`${monthLabel}每天喝奶量`} />
                : quiet(report.milk_total_count > 0 ? `有 ${report.milk_total_count} 次喝奶，但沒有填寫奶量` : '這個月沒有喝奶紀錄')}
            </ChartCard>

            <ChartCard icon="sleep" title="每天睡眠時間" note={sleepDays > 0 ? `${sleepDays}天有睡眠紀錄` : undefined}>
              {sleepDays > 0
                ? <DailyBarChart month={month} values={sleep} format={formatMinutes} axisFormat={hours} unitStep={60} label={`${monthLabel}每天睡眠時間`} />
                : quiet('這個月沒有睡眠紀錄')}
            </ChartCard>

            <ChartCard icon="diaper" title="每天換尿布" note={diaperDays > 0 ? `${diaperDays}天有紀錄` : undefined}>
              {diaperDays > 0
                ? <DailyBarChart month={month} values={diapers} format={times} unitStep={1} label={`${monthLabel}每天換尿布`} />
                : quiet('這個月沒有換尿布紀錄')}
            </ChartCard>

            <ChartCard icon="diaper" title="每天排便" note={bowelDays > 0 ? `${bowelDays}天有排便` : undefined}>
              {bowelDays > 0
                ? <DailyBarChart month={month} values={bowels} format={times} unitStep={1} label={`${monthLabel}每天排便`} />
                : quiet('這個月沒有排便紀錄')}
            </ChartCard>
          </>
        )}

        {height.length > 1 && <ChartCard icon="growth" title="身高" note={`量了${height.length}次`}><LineChart points={height} unit="cm" label="身高變化" /></ChartCard>}
        {weight.length > 1 && <ChartCard icon="growth" title="體重" note={`量了${weight.length}次`}><LineChart points={weight} unit="kg" label="體重變化" /></ChartCard>}

        <section aria-label="身高體重" className="rounded-[20px] bg-paper-raised border border-rule px-3.5 py-4 flex flex-col gap-3">
          <Heading
            title="身高體重"
            note="全部量測，不限本月"
            action={!isPreview && (
              <Link
                to={`/entry?child_id=${child.id}&tab=growth`}
                className="inline-block py-2.5 -my-2.5 px-1 -mx-1 text-[15px] text-accent hover:opacity-80 rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                新增
              </Link>
            )}
          />
          {growth.length > 0 ? <GrowthList items={growth} /> : quiet('還沒有身高、體重或頭圍紀錄')}
        </section>

        <p className="flex items-start gap-2 text-[14px] leading-relaxed text-ink-2 border-t border-rule pt-3">
          <span aria-hidden className="shrink-0 w-6 h-6 rounded-full border-2 border-ink-2 text-[13px] leading-5 text-center">i</span>
          數字都是保母和家長記錄的，沒有和別的孩子比較，也不是醫療建議
        </p>
      </>
    );
  };

  return (
    <Page
      title="月報"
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
          view={<ViewSwitch current="reports" hrefFor={ins.hrefFor} />}
        />
      )}
    >
      {body()}
    </Page>
  );
};

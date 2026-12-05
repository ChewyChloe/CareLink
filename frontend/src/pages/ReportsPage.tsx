import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, EmptyState, ErrorState, Figures, LoadingState, Page, StatTile } from '../components/ui';
import { useApi } from '../lib/useApi';
import { InsightsHeaderExtra, ViewSwitch } from '../features/insights/InsightsHeader';
import { DailyBarChart } from '../features/insights/DailyBarChart';
import { GrowthList } from '../features/insights/GrowthList';
import { formatMinutes } from '../features/insights/month';
import { GrowthReportData, previewReport, toDayMap } from '../features/insights/report';
import { useInsights } from '../features/insights/useInsights';

const nf = new Intl.NumberFormat('zh-TW');
const quiet = (text: string) => <p className="text-[15px] text-ink-2">{text}</p>;

/** Section heading with an optional ink-3 note and trailing link on the right. */
const Heading: React.FC<{ title: string; note?: React.ReactNode; action?: React.ReactNode }> = ({ title, note, action }) => (
  <div className="flex items-baseline justify-between gap-3">
    <h2 className="text-[17px] text-ink">{title}</h2>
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

        {report.total_records === 0 ? (
          <EmptyState
            icon="event_busy"
            title={`${monthLabel}還沒有紀錄`}
            description="保母記錄喝奶、睡眠後，這裡會整理成每天的趨勢。"
            action={<Button variant="outline" size="sm" onClick={() => navigate(ins.hrefFor('calendar'))}>看月曆</Button>}
            className="py-6"
          />
        ) : (
          <>
            <section aria-label={`${monthLabel}統計`}>
              <Figures>
                <StatTile label="紀錄" value={nf.format(report.total_records)} unit="筆" />
                <StatTile label="有紀錄的天數" value={report.attendance_days} unit="天" />
                <StatTile label={`喝奶總量，共 ${report.milk_total_count} 次`} value={nf.format(report.milk_total_volume_ml)} unit="ml" />
                <StatTile
                  label="每段睡眠平均"
                  value={report.nap_average_minutes > 0 ? formatMinutes(report.nap_average_minutes) : <span className="text-ink-3 text-[20px]">未記錄</span>}
                />
              </Figures>
            </section>

            <section aria-label="每天喝奶量" className="flex flex-col gap-3">
              <Heading title="每天喝奶量" note={milkDays > 0 ? `${milkDays} 天有奶量` : undefined} />
              {milkDays > 0
                ? <DailyBarChart month={month} values={milk} format={(v) => `${nf.format(v)} ml`} label={`${monthLabel}每天喝奶量`} />
                : quiet(report.milk_total_count > 0 ? `有 ${report.milk_total_count} 次喝奶，但沒有填寫奶量。` : '這個月沒有喝奶紀錄。')}
            </section>

            <section aria-label="每天睡眠時間" className="flex flex-col gap-3">
              <Heading title="每天睡眠時間" note={sleepDays > 0 ? `${sleepDays} 天有睡眠紀錄` : undefined} />
              {sleepDays > 0
                ? <DailyBarChart month={month} values={sleep} format={formatMinutes} label={`${monthLabel}每天睡眠時間`} />
                : quiet('這個月沒有睡眠紀錄。')}
            </section>
          </>
        )}

        <section aria-label="身高體重" className="flex flex-col gap-3">
          <Heading
            title="身高體重"
            note="全部量測，不限本月"
            action={!isPreview && (
              <Link
                to={`/entry?child_id=${child.id}&tab=growth`}
                className="inline-block py-2.5 -my-2.5 px-1 -mx-1 text-[15px] text-accent underline underline-offset-4 decoration-accent/30 hover:decoration-accent rounded-control focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                新增
              </Link>
            )}
          />
          {growth.length > 0 ? <GrowthList items={growth} /> : quiet('還沒有身高、體重或頭圍紀錄。')}
        </section>

        <p className="text-[13px] leading-relaxed text-ink-3">
          數字都來自托育現場的手動紀錄，不含生長曲線推算或醫療建議。
        </p>
      </>
    );
  };

  return (
    <Page
      title="月報"
      subtitle={child ? [child.nickname, child.ageText].filter(Boolean).join('，') : undefined}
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

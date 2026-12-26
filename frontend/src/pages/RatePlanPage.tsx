import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, CareIcon, ChildTabs, ChoiceChips, EmptyState, ErrorState, InlineAlert, LoadingState, Page, TextInput, useToast } from '../components/ui';
import { api } from '../lib/api';
import { ContractPhotos } from '../features/photos/ContractPhotos';
import { cx } from '../lib/cx';
import { useApi } from '../lib/useApi';
import { PlanResponse, RatePlan, Template, TempCareRates, WEEKDAY_LABEL } from '../features/billing/types';
import { ContractReadCard } from '../features/billing/ContractReadCard';
import { EstimateCard } from '../features/billing/EstimateCard';
import { SubsidySettings } from '../features/billing/SubsidyCard';
import type { ContractPhotosResponse } from '../features/photos/ContractPhotos';

const TEMPLATE_LABEL: Record<Template, { name: string; hint: string }> = {
  NEW_BABY: { name: '新寶寶', hint: '月費、臨托滿 6 小時算一天、夜托 19:00 起、副食按天' },
  OLD_BABY: { name: '舊寶寶', hint: '按時計費、夜托 21:00 起、副食每月固定' },
};
const day = (iso: string) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(new Date(iso));

const slash = (d: string) => d.split('-').map(Number).join('/');
/** The plan in plain sentences, as parents check it against the paper contract. */
export function describePlan(p: RatePlan): Array<[string, string]> {
  const temp = (t: TempCareRates) => t.day_rate === null
    ? `每小時 ${t.hourly}`
    : `每小時 ${t.hourly}，超過 ${t.day_threshold_hours} 小時算一天 ${t.day_rate}（一天 ${t.day_hours} 小時）`;
  const meals = p.meals.mode === 'NONE' ? '不另外收費' : p.meals.mode === 'MONTHLY' ? `每月 ${p.meals.amount}${p.meals.from === null ? '，還沒開始餵，先不收費' : p.meals.from ? `，${slash(p.meals.from)} 那個月起收費` : ''}${p.meals.holiday_per_meal ? `；假日有來，每餐 ${p.meals.holiday_per_meal}` : ''}` : `平日每天 ${p.meals.weekday}，假日每天 ${p.meals.holiday}`;
  const days = p.monthly.weekdays.map((d) => WEEKDAY_LABEL[d - 1]).join('、');
  const daily = p.monthly.amount !== null;
  return [
    ['怎麼來', daily ? `平日日托，每月 ${p.monthly.amount}，週${days} ${p.monthly.start} 到 ${p.monthly.end}` : '沒有月費，每次來才計費（臨托、假日、夜托）'],
    ...(daily ? [['延托', `${p.monthly.end} 後接，每小時 ${p.overtime_hourly}${(p.overtime_changes || []).map((c) => `（${slash(c.from)} 起 ${c.hourly}）`).join('')}，每 ${p.unit_minutes} 分鐘一單位，不滿一單位算一單位`] as [string, string]] : []),
    ['平日臨托', temp(p.temp.weekday)],
    ['假日臨托', temp(p.temp.holiday)],
    ['夜托', `${p.night.start} 到隔天 ${p.night.end}，平日每晚 ${p.night.weekday_rate}，假日每晚 ${p.night.holiday_rate}${p.night.morning_extra_until ? `；隔天 ${p.night.end} 到 ${p.night.morning_extra_until} 按平日臨托時薪另計` : ''}`],
    ['副食費', meals],
    ...(daily ? [['病假退費', `有醫院收據，連續病假第 ${p.sick_leave.refund_from_day} 天起退日費的 ${Math.round(p.sick_leave.refund_ratio * 100)}%${p.sick_leave.daily_fee === null ? '（日費還沒填寫）' : `，日費 ${p.sick_leave.daily_fee}`}`] as [string, string]] : []),
    ...(daily && p.personal_leave ? [['家長請假退費', `不是生病、連續請假第 ${p.personal_leave.refund_from_day} 天起退日費的 ${Math.round(p.personal_leave.refund_ratio * 100)}%`] as [string, string]] : []),
    ['佳節禮金', p.festival_bonuses.length ? p.festival_bonuses.map((b) => `${b.label} ${b.amount ?? '還沒填寫'}`).join('、') : '沒有'],
  ];
}

/**
 * 收費方式: the caregiver copies the paper contract into numbers, starting from 新寶寶 or 舊寶寶;
 * a parent reads it in plain words and taps 和紙本一樣.
 */
export function RatePlanPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const grants = (user?.grants || []).filter((g) => ['CAREGIVER', 'GUARDIAN', 'CO_PARENT'].includes(g.role));
  const grant = grants.find((g) => g.childId === params.get('child_id')) || grants[0];
  const childId = grant?.childId;
  const res = useApi<PlanResponse>(childId ? `/api/children/${childId}/rate-plan` : null);
  const photos = useApi<ContractPhotosResponse>(childId ? `/api/children/${childId}/contract-photos` : null);
  const [template, setTemplate] = useState<Template>('NEW_BABY');
  const [plan, setPlan] = useState<RatePlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Contract photos changed here: the parent has to check again (reloading the plan would drop unsaved edits). */
  const [recheck, setRecheck] = useState(false);

  useEffect(() => {
    if (!res.data) return;
    const t = res.data.template || 'NEW_BABY';
    setTemplate(t);
    setPlan(structuredClone(res.data.plan || res.data.templates[t]));
    setError('');
    setRecheck(false);
  }, [res.data]);

  const selectChild = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };
  const pickTemplate = (t: Template) => {
    if (!res.data) return;
    setTemplate(t);
    setPlan(structuredClone(res.data.templates[t]));
  };
  /** Copies the plan and lets `fn` change the copy. */
  const edit = (fn: (p: RatePlan) => void) => setPlan((p) => { if (!p) return p; const next = structuredClone(p); fn(next); return next; });

  async function save() {
    if (!plan || !childId) return;
    setBusy(true); setError('');
    try { res.setData(await api<PlanResponse>(`/api/children/${childId}/rate-plan`, { method: 'PUT', body: { template, plan } })); toast('已儲存，家長會看到並核對'); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function check() {
    if (!childId) return;
    setBusy(true); setError('');
    try { res.setData(await api<PlanResponse>(`/api/children/${childId}/rate-plan/check`, { method: 'POST' })); toast('已核對，謝謝'); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const body = () => {
    if (!childId) return <EmptyState icon="child_care" title="還沒有孩子" description="接受照護邀請後，就能在這裡查看收費方式" />;
    if (res.error && !res.data) return <ErrorState message={`載入失敗：${res.error.message}`} onRetry={res.reload} />;
    if (!res.data || !plan) return <LoadingState label="載入收費方式" rows={3} />;
    const d = res.data;

    if (!d.can_edit) {
      if (!d.plan) return <EmptyState icon="receipt_long" title="保母還沒填寫收費方式" description="保母照紙本契約填寫完成後，會在這裡請你核對" />;
      return (
        <>
          <p className="text-[16px] text-ink-2">保母照紙本契約填寫的收費方式（{d.plan.name}）。請和紙本比對，一樣的話按下面的按鈕</p>
          <ContractPhotos childId={childId} />
          <dl className="rounded-[20px] bg-paper-raised border border-rule px-4">
            {describePlan(d.plan).map(([k, v], i) => (
              <div key={k} className={cx('py-3', i > 0 && 'dash-rule bg-top')}>
                <dt className="text-[15px] text-ink-2">{k}</dt>
                <dd className="text-[17px] text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          {d.parent_checked_at
            ? <InlineAlert tone="success">{day(d.parent_checked_at)} 已核對，和紙本一樣。保母之後修改數字，會再請你核對</InlineAlert>
            : <Button block size="lg" loading={busy} onClick={check}>和紙本契約一樣</Button>}
          <p className="text-[14px] text-ink-2">不一樣的話，請直接跟保母說，保母修改後會再請你核對</p>
          <SubsidySettings childId={childId} />
          <EstimateCard childId={childId} enrolled={d.plan.monthly.amount !== null} fullWeek={d.plan.monthly.amount !== null && d.plan.monthly.weekdays.length >= 5} />
        </>
      );
    }

    const t = plan.temp;
    return (
      <>
        {d.plan && (d.parent_checked_at && !recheck
          ? <InlineAlert tone="success">家長 {day(d.parent_checked_at)} 核對過。修改數字會再請家長核對</InlineAlert>
          : <InlineAlert tone="info">家長還沒核對。儲存後家長會看到，請他們和紙本比對</InlineAlert>)}

        <ContractPhotos childId={childId} onChanged={() => { setRecheck(true); photos.reload(); }} />
        {(photos.data?.photos?.length || 0) > 0 && (
          <ContractReadCard childId={childId} hasPlan={Boolean(d.plan)} onDraft={(draft) => { setTemplate(draft.template); setPlan(structuredClone(draft.plan)); }} />
        )}

        <Section title="從哪個範本開始">
          <ChoiceChips label="範本" columns={2} value={template} onChange={pickTemplate} options={(['NEW_BABY', 'OLD_BABY'] as Template[]).map((k) => ({ value: k, label: TEMPLATE_LABEL[k].name }))} />
          <p className="text-[14px] text-ink-2">{TEMPLATE_LABEL[template].hint}。換範本會換掉下面的數字</p>
          <Text label="方案名稱（家長會看到）" value={plan.name} onChange={(v) => edit((p) => { p.name = v; })} />
        </Section>

        <Section title="這個孩子怎麼來">
          <ChoiceChips label="這個孩子怎麼來" columns={2} value={plan.monthly.amount !== null ? 'DAILY' : 'ONLY'}
            onChange={(v) => edit((p) => { p.monthly.amount = v === 'DAILY' ? 19000 : null; })}
            options={[{ value: 'DAILY', label: '平日日托' }, { value: 'ONLY', label: '臨托・假日・夜托' }]} />
          <p className="text-[14px] text-ink-2">{plan.monthly.amount !== null
            ? '每月收月費，固定的日子來；晚接算延托，其他時間算臨托或夜托'
            : '沒有月費，每次來才計費：平日算平日臨托，假日算假日臨托，過夜算夜托'}</p>
          {plan.monthly.amount !== null && (
            <>
              <Num label="每月" value={plan.monthly.amount} onChange={(v) => edit((p) => { p.monthly.amount = v ?? 0; })} unit="元" />
              <div className="grid grid-cols-2 gap-3">
                <Time label="幾點開始" value={plan.monthly.start} onChange={(v) => edit((p) => { p.monthly.start = v; })} />
                <Time label="幾點結束（之後算延托）" value={plan.monthly.end} onChange={(v) => edit((p) => { p.monthly.end = v; })} />
              </div>
              <div role="group" aria-label="收托的星期" className="grid grid-cols-7 gap-1.5">
                {WEEKDAY_LABEL.map((w, i) => {
                  const on = plan.monthly.weekdays.includes(i + 1);
                  return (
                    <button key={w} type="button" aria-pressed={on} onClick={() => edit((p) => { p.monthly.weekdays = on ? p.monthly.weekdays.filter((x) => x !== i + 1) : [...p.monthly.weekdays, i + 1].sort(); })}
                      className={cx('h-11 rounded-full text-[15px] border-2', on ? 'bg-sun-soft border-sun text-ink' : 'bg-paper-raised border-rule text-ink-2')}>{w}</button>
                  );
                })}
              </div>
            </>
          )}
        </Section>

        <Section title={plan.monthly.amount !== null ? '延托與計費單位' : '計費單位'}>
          {plan.monthly.amount !== null && <Num label="延托每小時" value={plan.overtime_hourly} onChange={(v) => edit((p) => { p.overtime_hourly = v ?? 0; })} unit="元" />}
          {plan.monthly.amount !== null && (plan.overtime_changes || []).map((c, i) => (
            <div key={i} className="rounded-[18px] bg-paper border border-rule px-3 py-3 grid grid-cols-[1fr_auto] gap-2 items-end">
              <div className="col-span-2"><DateField label="從這天起" value={c.from} onChange={(v) => edit((p) => { p.overtime_changes![i].from = v; })} /></div>
              <Num label="改成每小時" value={c.hourly} onChange={(v) => edit((p) => { p.overtime_changes![i].hourly = v ?? 0; })} unit="元" />
              <Button type="button" size="sm" variant="ghost" className="h-12" aria-label={`刪除第 ${i + 1} 次延托調整`} onClick={() => edit((p) => { p.overtime_changes!.splice(i, 1); })}>刪除</Button>
            </div>
          ))}
          {plan.monthly.amount !== null && (
            <Button type="button" size="sm" variant="tonal" className="self-start" onClick={() => edit((p) => {
              const last = p.overtime_changes?.[p.overtime_changes.length - 1];
              const year = last ? Number(last.from.slice(0, 4)) + 1 : new Date().getFullYear() + 1;
              p.overtime_changes = [...(p.overtime_changes || []), { from: `${year}-01-01`, hourly: last?.hourly ?? p.overtime_hourly }];
            })}>明年起調整延托費</Button>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-[15px] text-ink">每幾分鐘算一單位（不滿一單位算一單位）</span>
            <ChoiceChips label="計費單位" value={String(plan.unit_minutes) as '15' | '30' | '60'} onChange={(v) => edit((p) => { p.unit_minutes = Number(v); })} options={[{ value: '15', label: '15 分鐘' }, { value: '30', label: '30 分鐘' }, { value: '60', label: '1 小時' }]} />
          </div>
        </Section>

        {(['weekday', 'holiday'] as const).map((k) => (
          <Section key={k} title={k === 'weekday' ? '平日臨托' : '假日臨托'}>
            <Num label="每小時" value={t[k].hourly} onChange={(v) => edit((p) => { p.temp[k].hourly = v ?? 0; })} unit="元" />
            <Toggle label="待得久，改以一天的價錢計費" on={t[k].day_rate !== null} onChange={(on) => edit((p) => { p.temp[k].day_rate = on ? (k === 'weekday' ? 1300 : 2000) : null; })} />
            {t[k].day_rate !== null && (
              <>
                <Num label="一天的價錢" value={t[k].day_rate} onChange={(v) => edit((p) => { p.temp[k].day_rate = v ?? 0; })} unit="元" />
                <div className="grid grid-cols-2 gap-3">
                  <Num label="滿幾小時算一天" value={t[k].day_threshold_hours} onChange={(v) => edit((p) => { p.temp[k].day_threshold_hours = v ?? 0; })} unit="小時" />
                  <Num label="一天包幾小時" value={t[k].day_hours} onChange={(v) => edit((p) => { p.temp[k].day_hours = v ?? 0; })} unit="小時" />
                </div>
              </>
            )}
          </Section>
        ))}

        <Section title="夜托（每晚）">
          <div className="grid grid-cols-2 gap-3">
            <Time label="晚上幾點起" value={plan.night.start} onChange={(v) => edit((p) => { p.night.start = v; })} />
            <Time label="隔天幾點" value={plan.night.end} onChange={(v) => edit((p) => { p.night.end = v; })} />
            <Num label="平日每晚" value={plan.night.weekday_rate} onChange={(v) => edit((p) => { p.night.weekday_rate = v ?? 0; })} unit="元" />
            <Num label="假日每晚" value={plan.night.holiday_rate} onChange={(v) => edit((p) => { p.night.holiday_rate = v ?? 0; })} unit="元" />
          </div>
          <Toggle label={`隔天 ${plan.night.end} 後還沒接，按平日臨托時薪另計`} on={plan.night.morning_extra_until !== null} onChange={(on) => edit((p) => { p.night.morning_extra_until = on ? '08:00' : null; })} />
          {plan.night.morning_extra_until !== null && <Time label="另計到幾點" value={plan.night.morning_extra_until} onChange={(v) => edit((p) => { p.night.morning_extra_until = v; })} />}
        </Section>

        <Section title="副食費">
          <ChoiceChips label="副食費計算方式" value={plan.meals.mode} onChange={(m) => edit((p) => { p.meals = m === 'NONE' ? { mode: 'NONE' } : m === 'MONTHLY' ? { mode: 'MONTHLY', amount: 1500 } : { mode: 'PER_DAY', weekday: 200, holiday: 200 }; })}
            options={[{ value: 'NONE', label: '不另外收費' }, { value: 'MONTHLY', label: '每月固定' }, { value: 'PER_DAY', label: '有來才計費' }]} />
          {plan.meals.mode === 'MONTHLY' && <Num label="每月" value={plan.meals.amount} onChange={(v) => edit((p) => { if (p.meals.mode === 'MONTHLY') p.meals.amount = v ?? 0; })} unit="元" />}
          {plan.meals.mode === 'MONTHLY' && (
            <>
              <Toggle label="開始餵副食品的那個月才收費" on={plan.meals.from !== undefined} onChange={(on) => edit((p) => { if (p.meals.mode !== 'MONTHLY') return; if (on) p.meals.from = null; else delete p.meals.from; })} />
              {plan.meals.from !== undefined && (
                <>
                  <DateField label="哪天開始餵（還沒開始先留空）" value={plan.meals.from || ''} onChange={(v) => edit((p) => { if (p.meals.mode === 'MONTHLY') p.meals.from = v || null; })} />
                  {plan.meals.from === null && <p className="text-[14px] text-ink-2">日期空白的時候，帳單不會收取副食費</p>}
                </>
              )}
              <Toggle label="假日餐食另外按餐收費" on={plan.meals.holiday_per_meal != null} onChange={(on) => edit((p) => { if (p.meals.mode === 'MONTHLY') p.meals.holiday_per_meal = on ? 100 : null; })} />
              {plan.meals.holiday_per_meal != null && <Num label="假日每餐" value={plan.meals.holiday_per_meal} onChange={(v) => edit((p) => { if (p.meals.mode === 'MONTHLY') p.meals.holiday_per_meal = v ?? 0; })} unit="元" />}
              {plan.meals.holiday_per_meal != null && <p className="text-[14px] text-ink-2">照假日那天的用餐紀錄計算餐數</p>}
            </>
          )}
          {plan.meals.mode === 'PER_DAY' && (
            <div className="grid grid-cols-2 gap-3">
              <Num label="平日每天" value={plan.meals.weekday} onChange={(v) => edit((p) => { if (p.meals.mode === 'PER_DAY') p.meals.weekday = v ?? 0; })} unit="元" />
              <Num label="假日每天" value={plan.meals.holiday} onChange={(v) => edit((p) => { if (p.meals.mode === 'PER_DAY') p.meals.holiday = v ?? 0; })} unit="元" />
            </div>
          )}
        </Section>

        {plan.monthly.amount !== null && (
        <Section title="病假退費（要有醫院收據）">
            <div className="grid grid-cols-2 gap-3">
              <Num label="連續第幾天起" value={plan.sick_leave.refund_from_day} onChange={(v) => edit((p) => { p.sick_leave.refund_from_day = v ?? 1; })} unit="天" />
              <Num label="退費比例" value={Math.round(plan.sick_leave.refund_ratio * 100)} onChange={(v) => edit((p) => { p.sick_leave.refund_ratio = Math.min(100, v ?? 0) / 100; })} unit="%" />
            </div>
            <Num label="一天的費用" value={plan.sick_leave.daily_fee} nullable onChange={(v) => edit((p) => { p.sick_leave.daily_fee = v; })} unit="元" />
            {plan.sick_leave.daily_fee === null && <p className="text-[14px] text-ink-2">一天的費用還沒填寫：有病假要退費時，帳單會先寫「待設定」，填寫後才能送出</p>}
          </Section>
        )}

        {plan.monthly.amount !== null && (
          <Section title="家長請假退費（不是生病）">
            <Toggle label="連續請假久了要退費" on={Boolean(plan.personal_leave)} onChange={(on) => edit((p) => { p.personal_leave = on ? { refund_from_day: 4, refund_ratio: 0.5 } : null; })} />
            {plan.personal_leave ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Num label="連續第幾天起" value={plan.personal_leave.refund_from_day} onChange={(v) => edit((p) => { p.personal_leave!.refund_from_day = v ?? 1; })} unit="天" />
                  <Num label="請假退費比例" value={Math.round(plan.personal_leave.refund_ratio * 100)} onChange={(v) => edit((p) => { p.personal_leave!.refund_ratio = Math.min(100, v ?? 0) / 100; })} unit="%" />
                </div>
                <p className="text-[14px] text-ink-2">用上面病假退費的「一天的費用」計算</p>
              </>
            ) : <p className="text-[14px] text-ink-2">現在是事假不退費</p>}
          </Section>
        )}

        <Section title="佳節禮金">
          {plan.festival_bonuses.map((b, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
              <Text label="名稱" value={b.label} onChange={(v) => edit((p) => { p.festival_bonuses[i].label = v; })} />
              <Num label="金額" value={b.amount} nullable onChange={(v) => edit((p) => { p.festival_bonuses[i].amount = v; })} unit="元" />
              <Button type="button" size="sm" variant="ghost" className="h-12" onClick={() => edit((p) => { p.festival_bonuses.splice(i, 1); })}>刪除</Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="tonal" className="self-start" onClick={() => edit((p) => { p.festival_bonuses.push({ label: '', amount: null }); })}>新增禮金</Button>
          <p className="text-[14px] text-ink-2">禮金不會自動加入帳單，到了那個月在帳單上按「加上禮金」</p>
        </Section>

        <SubsidySettings childId={childId} />
        <EstimateCard childId={childId} plan={plan} enrolled={plan.monthly.amount !== null} fullWeek={plan.monthly.amount !== null && plan.monthly.weekdays.length >= 5} />

        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        <div className="sticky bottom-24 z-10 -mx-4 px-4 pt-3 pb-1 bg-gradient-to-t from-paper via-paper to-transparent">
          <Button block size="lg" loading={busy} onClick={save}>儲存收費方式</Button>
        </div>
      </>
    );
  };

  return (
    <Page
      title="收費方式"
      subtitle={grants.length === 1 ? grant?.childAlias : undefined}
      back={`/billing${childId ? `?child_id=${childId}` : ''}`}
      plainBack
      headerExtra={grants.length > 1 ? <ChildTabs items={grants.map((g) => ({ id: g.childId, name: g.childAlias || '寶寶' }))} value={childId} onChange={selectChild} className="pt-3" /> : undefined}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <CareIcon name="billing" size={56} />
          <p className="text-[15px] text-ink-2 flex-1">照紙本契約填寫，帳單會照這些數字和到達、離開時間自動計算</p>
        </div>
        {body()}
      </div>
    </Page>
  );
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-3">
    <h2 className="text-[19px] text-ink font-heavy">{title}</h2>
    {children}
  </section>
);

const Num: React.FC<{ label: string; value: number | null; onChange: (v: number | null) => void; unit?: string; nullable?: boolean }> = ({ label, value, onChange, unit, nullable }) => (
  <label className="flex flex-col justify-between gap-1 text-[14px] text-ink-2 min-w-0">
    {label}
    <span className="relative">
      <TextInput aria-label={label} inputMode="numeric" value={value === null ? '' : String(value)} placeholder={nullable ? '還沒填寫' : '0'}
        onChange={(e) => { const raw = e.target.value.replace(/[^\d]/g, ''); onChange(raw === '' ? (nullable ? null : 0) : Number(raw)); }}
        className={cx('text-[18px]', unit && (unit.length > 1 ? 'pr-14' : 'pr-9'))} />
      {unit && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[14px] text-ink-2 pointer-events-none">{unit}</span>}
    </span>
  </label>
);
const DateField: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <label className="flex flex-col gap-1 text-[14px] text-ink-2 min-w-0">{label}<TextInput type="date" value={value} onChange={(e) => onChange(e.target.value)} /></label>
);
const Time: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <label className="flex flex-col gap-1 text-[14px] text-ink-2">{label}<TextInput type="time" value={value} onChange={(e) => onChange(e.target.value)} /></label>
);
const Text: React.FC<{ label: string; value: string; onChange: (v: string) => void }> = ({ label, value, onChange }) => (
  <label className="flex flex-col gap-1 text-[14px] text-ink-2">{label}<TextInput value={value} maxLength={20} onChange={(e) => onChange(e.target.value)} /></label>
);
const Toggle: React.FC<{ label: string; on: boolean; onChange: (on: boolean) => void }> = ({ label, on, onChange }) => (
  <label className="flex items-center gap-3 min-h-[44px] text-[16px] text-ink">
    <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="w-6 h-6 accent-[rgb(var(--sun))]" />
    {label}
  </label>
);

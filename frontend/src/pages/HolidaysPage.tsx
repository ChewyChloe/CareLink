import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Button, CareIcon, EmptyState, ErrorState, InlineAlert, LoadingState, Page, TextInput, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';

interface Settings { city: string | null; cities: string[]; calendarUntil: string | null }
interface Day { date: string; holiday: boolean; source: 'OVERRIDE' | 'CLOSURE' | 'CALENDAR' | 'WEEKEND'; name: string | null; partialClosure?: string | null }

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const label = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]}）`;

/** Why a day is (not) off, in a few words. */
function reason(d: Day) {
  if (d.source === 'OVERRIDE') return d.holiday ? `你設定放假${d.name ? `・${d.name}` : ''}` : `你設定照常收托${d.name ? `・${d.name}` : ''}`;
  if (d.source === 'CLOSURE') return `颱風停班・${d.name || ''}`;
  return d.name || (d.holiday ? '週末' : '補班日');
}

const weekend = (d: string) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());
/** Plain weekends are left out: named holidays, make-up working Saturdays, closures and the caregiver's own days. */
const worthShowing = (d: Day) => d.source === 'OVERRIDE' || d.source === 'CLOSURE' || Boolean(d.partialClosure)
  || (d.source === 'CALENDAR' && (d.holiday ? Boolean(d.name) : weekend(d.date)));

/** For parents: the caregiver's days off coming up, to read only. */
function ParentDays({ childId, alias }: { childId: string; alias: string }) {
  const from = today();
  const days = useApi<Day[]>(`/api/calendar/days?from=${from}&to=${plus(from, 90)}&child_id=${childId}`);
  if (days.error) return <ErrorState message={`載入失敗：${days.error.message}`} onRetry={days.reload} />;
  if (!days.data) return <LoadingState label="載入假日" rows={2} />;
  const shown = days.data.filter(worthShowing);
  return (
    <section aria-labelledby="hd-parent" className="flex flex-col gap-3">
      <h2 id="hd-parent" className="text-[20px] text-ink font-heavy">{alias}的保母接下來的假日</h2>
      <p className="text-[15px] text-ink-2 -mt-1">保母修改放假日，或遇到颱風停班，你會收到 LINE</p>
      {shown.length === 0 ? <p className="text-[15px] text-ink-2">接下來三個月沒有國定假日，週末照常放假</p> : (
        <ul className="flex flex-col rounded-[20px] bg-paper-raised border border-rule px-4">
          {shown.map((d, i) => (
            <li key={d.date} className={'flex items-center gap-3 py-3 min-h-[64px] ' + (i ? 'dash-rule bg-top' : '')}>
              <span className={'w-2.5 h-2.5 rounded-full shrink-0 ' + (d.holiday ? 'bg-dot-orange' : 'bg-dot-green')} aria-hidden />
              <span className="flex-1 min-w-0">
                <span className="block text-[17px] text-ink">{label(d.date)} {d.holiday ? '放假' : '照常收托'}</span>
                <span className="block text-[14px] text-ink-2">{[d.source === 'OVERRIDE' ? `保母設定${d.name ? `・${d.name}` : ''}` : reason(d), d.partialClosure ? `部分停班：${d.partialClosure}` : ''].filter(Boolean).join('・')}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The caregiver's city (typhoon closures are per city) and the days off coming up: national
 * holidays from the government calendar, typhoon closures, and their own changes.
 */
export function HolidaysPage() {
  const { user, login } = useAuth();
  const toast = useToast();
  const isCaregiver = Boolean(user?.grants.some((g) => g.role === 'CAREGIVER'));
  const settings = useApi<Settings>(isCaregiver ? '/api/calendar/settings' : null);
  const from = today();
  const days = useApi<Day[]>(isCaregiver ? `/api/calendar/days?from=${from}&to=${plus(from, 90)}` : null);
  const [city, setCity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [extra, setExtra] = useState('');

  useEffect(() => { setCity(settings.data?.city || ''); }, [settings.data?.city]);

  async function saveCity(next: string) {
    setCity(next); setBusy(true); setError('');
    try { settings.setData(await api<Settings>('/api/calendar/city', { method: 'PUT', body: { city: next } })); days.reload(); toast(`颱風假會照${next}的公告`); }
    catch (e) { setError(`儲存失敗：${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  async function setDay(date: string, isHoliday: boolean | null) {
    setBusy(true); setError('');
    try { await api(`/api/calendar/overrides/${date}`, { method: 'PUT', body: { isHoliday } }); days.reload(); setExtra(''); }
    catch (e) { setError(`儲存失敗：${(e as Error).message}`); }
    finally { setBusy(false); }
  }

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" description="登入 LINE 後才能設定假日" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!isCaregiver) {
      const kids = user.grants.filter((g, i, all) => all.findIndex((x) => x.childId === g.childId) === i);
      if (!kids.length) return <EmptyState icon="calendar_month" title="假日由保母設定" description="國定假日照政府行事曆，颱風假照保母所在縣市的公告" />;
      return <>{kids.map((g) => <ParentDays key={g.childId} childId={g.childId} alias={g.childAlias || '寶寶'} />)}</>;
    }
    if (settings.error) return <ErrorState message={`載入失敗：${settings.error.message}`} onRetry={settings.reload} />;
    if (!settings.data) return <LoadingState label="載入設定" rows={2} />;
    const shown = (days.data || []).filter(worthShowing);
    return (
      <>
        <section aria-labelledby="hd-city" className="flex flex-col gap-3">
          <div className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
            <div className="flex-1">
              <h2 id="hd-city" className="text-[24px] leading-8 text-ink font-heavy">你在哪個縣市收托？</h2>
              <p className="text-[15px] leading-6 text-ink-2 mt-1">颱風停班是各縣市公告的，CareLink 會照你選擇的縣市計算</p>
            </div>
            <CareIcon name="calendar" size={84} />
          </div>
          <label className="flex flex-col gap-1 text-[15px] text-ink-2">所在縣市
            <select
              value={city}
              disabled={busy}
              onChange={(e) => e.target.value && saveCity(e.target.value)}
              className="h-14 rounded-[16px] border border-rule bg-paper-raised px-4 text-[18px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
            >
              <option value="" disabled>請選擇</option>
              {settings.data.cities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          {!settings.data.city && <InlineAlert tone="info">還沒選擇縣市，目前只計算國定假日，選擇縣市後才會計算颱風假</InlineAlert>}
        </section>

        {error && <InlineAlert tone="error">{error}</InlineAlert>}

        <section aria-labelledby="hd-list" className="flex flex-col gap-3">
          <h2 id="hd-list" className="text-[20px] text-ink font-heavy">接下來的假日</h2>
          <p className="text-[15px] text-ink-2 -mt-1">照政府行事曆{settings.data.calendarUntil ? `（已更新到 ${settings.data.calendarUntil.slice(0, 4)} 年底）` : ''}，臨時放假和颱風假會自動加入。哪天不一樣，可以直接修改</p>
          {days.error ? <ErrorState message={`載入失敗：${days.error.message}`} onRetry={days.reload} />
            : !days.data ? <LoadingState label="載入假日" rows={2} />
            : shown.length === 0 ? <p className="text-[15px] text-ink-2">接下來三個月沒有國定假日</p>
            : (
              <ul className="flex flex-col rounded-[20px] bg-paper-raised border border-rule px-4">
                {shown.map((d, i) => (
                  <li key={d.date} className={'flex items-center gap-3 py-3 min-h-[64px] ' + (i ? 'dash-rule bg-top' : '')}>
                    <span className={'w-2.5 h-2.5 rounded-full shrink-0 ' + (d.holiday ? 'bg-dot-orange' : 'bg-dot-green')} aria-hidden />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[17px] text-ink">{label(d.date)} {d.holiday ? '放假' : '照常收托'}</span>
                      <span className="block text-[14px] text-ink-2">{[reason(d), d.partialClosure ? `部分停班：${d.partialClosure}` : ''].filter(Boolean).join('・')}</span>
                    </span>
                    {d.source === 'OVERRIDE'
                      ? <Button size="sm" variant="tonal" disabled={busy} onClick={() => setDay(d.date, null)}>恢復</Button>
                      : <Button size="sm" variant="tonal" disabled={busy} onClick={() => setDay(d.date, !d.holiday)}>{d.holiday ? '改成收托' : '改成放假'}</Button>}
                  </li>
                ))}
              </ul>
            )}
          <form className="flex gap-2 items-end" onSubmit={(e) => { e.preventDefault(); if (extra) setDay(extra, true); }}>
            <label className="flex-1 flex flex-col gap-1 text-[15px] text-ink-2">另外放假的日子
              <TextInput type="date" min={from} value={extra} onChange={(e) => setExtra(e.target.value)} aria-label="另外放假的日子" />
            </label>
            <Button type="submit" variant="tonal" disabled={busy || !extra} className="h-12 shrink-0">設為放假</Button>
          </form>
        </section>
      </>
    );
  };

  return <Page title="假日與縣市" back="/children" plainBack>{body()}</Page>;
}

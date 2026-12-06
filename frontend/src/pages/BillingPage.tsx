import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { BottomSheet, Card, CareIcon, CareIconName, ErrorState, Icon, LoadingState, Page } from '../components/ui';
import { useApi } from '../lib/useApi';

interface SettlementLine {
  id: string;
  item_type: string;
  item_name: string;
  quantity: number;
  unit: string;
  unit_rate: number;
  amount: number;
}

interface Evidence {
  scheduled_end?: string;
  actual_checkout?: string;
  overtime_minutes?: number;
  units?: number;
  unit_rate?: number;
  overtime_fee?: number;
  source_type?: string;
  date_display?: string;
}

interface SettlementData {
  id: string;
  child_name?: string;
  period: string;
  status: string;
  total_amount: number;
  base_amount: number;
  overtime_amount: number;
  blocking_reasons?: Array<{ code: string; reason: string }> | null;
  lines: SettlementLine[];
  evidence_summary: Evidence;
}

const money = (n: number) => `NT$${n.toLocaleString('en-US')}`;
const SOURCE: Record<string, string> = { LINE_AI: 'LINE 整理後經確認', MANUAL: '手動紀錄', SYSTEM: '系統紀錄' };

/** One charge: sticker | name and status | amount with a link to how it was worked out. */
const LineCard: React.FC<{
  icon: React.ReactNode; name: string; chip: string; amount: string; detail?: string; onDetail?: () => void;
}> = ({ icon, name, chip, amount, detail, onDetail }) => (
  <Card tone="raised" className="border border-rule !p-4">
    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
      <span className="pr-3 border-r-2 border-rule">{icon}</span>
      <div className="min-w-0">
        <p className="text-[20px] leading-7 font-heavy text-ink">{name}</p>
        <span className="mt-1 inline-flex h-7 items-center px-3 rounded-full bg-well-2 text-ink-2 text-[14px]">{chip}</span>
      </div>
      <div className="pl-3 border-l-2 border-rule text-right">
        <p className="text-[21px] font-heavy text-ink whitespace-nowrap">{amount}</p>
        {onDetail && (
          <button type="button" onClick={onDetail} className="mt-1 text-[14px] text-ink-2 inline-flex items-center gap-0.5 hover:text-ink">
            計算依據<Icon name="arrow_forward" size={16} />
          </button>
        )}
      </div>
    </div>
    {detail && <p className="mt-2.5 text-[15px] leading-6 text-ink-2">{detail}</p>}
  </Card>
);

const Disc: React.FC<{ icon: string; className: string }> = ({ icon, className }) => (
  <span className={`w-12 h-12 rounded-full grid place-items-center ${className}`}><Icon name={icon} size={28} /></span>
);
const Sticker = (name: CareIconName) => <CareIcon name={name} size={46} />;

export function BillingPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const period = params.get('period') || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit' }).format(new Date());
  const childId = params.get('child_id') || params.get('childId') || user?.grants?.[0]?.childId || '';
  // Only a developer build, asked explicitly and with no child, may show the demo bill.
  const devDemo = Boolean(import.meta.env.DEV && params.get('demo') === 'true' && !childId);
  const childAlias = user?.grants?.find((g) => g.childId === childId)?.childAlias;
  const { data, error, loading, reload } = useApi<SettlementData | SettlementData[]>(
    childId ? `/api/children/${childId}/billing/summary?period=${period}` : devDemo ? `/api/billing/demo-showcase?period=${period}` : null,
  );
  const [showEvidence, setShowEvidence] = useState(false);
  const s = Array.isArray(data) ? data[0] : data;
  const [y, m] = period.split('-').map(Number);
  const q = childId ? `?child_id=${childId}` : '';

  let body: React.ReactNode;
  if (!childId && !devDemo) body = <ErrorState message="無法判斷是哪個孩子，請從首頁選擇孩子。" />;
  else if (loading) body = <LoadingState label="正在計算本月費用" />;
  else if (error || !s) body = <ErrorState message={`無法載入費用：${error?.message || '這個月還沒有資料'}`} onRetry={reload} />;
  else {
    const ev = s.evidence_summary || {};
    const blocked = s.status === 'BLOCKED' || Boolean(s.blocking_reasons?.length);
    const reasons = s.blocking_reasons?.length ? s.blocking_reasons.map((r) => r.reason) : blocked ? ['還缺少計算需要的資料。'] : [];
    const hasCheckout = Boolean(ev.actual_checkout && /\d/.test(ev.actual_checkout));
    const overtimeDetail = hasCheckout && ev.scheduled_end
      ? `${ev.scheduled_end} 開始逾時 → ${ev.actual_checkout} 接回（${ev.overtime_minutes ?? 0}分鐘／${ev.units ?? 0}單位）`
      : '這個月還沒有逾時的接回紀錄。';
    const others = s.lines.filter((l) => l.item_type !== 'BASE' && l.item_type !== 'OVERTIME');

    body = (
      <>
        {devDemo && <p role="status" className="text-[14px] text-accent">DEMO／合成資料</p>}

        <Card tone="raised" className="border border-rule !p-5">
          <span className={`inline-flex h-10 items-center px-4 rounded-full text-[18px] font-heavy ${blocked ? 'bg-sun-mid text-ink' : 'bg-accent-soft text-accent'}`}>
            {blocked ? '待補資料（BLOCKED）' : '待家長核對'}
          </span>
          <div className="mt-4 grid grid-cols-2">
            <div className="pr-4 border-r-2 border-rule">
              <p className="text-[16px] text-ink-2">受託幼兒</p>
              <p className="mt-1 text-[30px] leading-10 font-heavy text-ink break-keep">{s.child_name || childAlias || '孩子'}</p>
            </div>
            <div className="pl-5">
              <p className="text-[16px] text-ink-2">應付總金額</p>
              <p className="mt-1 text-[32px] leading-10 font-heavy text-ink whitespace-nowrap">{money(s.total_amount)}</p>
              {blocked && <p className="text-[15px] text-ink-2">尚無法計算</p>}
            </div>
          </div>
        </Card>

        {blocked && (
          <div role="alert" className="flex items-center gap-4 rounded-card bg-sun-soft px-5 py-5">
            <Icon name="warning" size={40} className="text-ink shrink-0" />
            <span aria-hidden className="self-stretch border-l-2 border-ink/15" />
            <div className="min-w-0">
              <p className="text-[20px] font-heavy text-ink">暫無法完成費用計算</p>
              {reasons.map((r) => <p key={r} className="mt-1 text-[15px] text-ink-2">{r}</p>)}
            </div>
          </div>
        )}

        <div className="border-t border-rule pt-4 flex flex-col gap-3">
          <h2 className="text-[24px] leading-8 font-heavy text-ink">費用項目明細</h2>
          {s.base_amount > 0 && (
            <LineCard icon={Sticker('calendar')} name="基本托育費" chip="常態月費" amount={money(s.base_amount)} />
          )}
          <LineCard
            icon={<Disc icon="schedule" className="bg-[#F5915A] text-ink" />}
            name="逾時托育"
            chip={hasCheckout ? '依接回紀錄計算' : '缺少完整依據'}
            amount={money(s.overtime_amount)}
            detail={overtimeDetail}
            onDetail={() => setShowEvidence(true)}
          />
          {others.map((l) => (
            <LineCard key={l.id} icon={Sticker('billing')} name={l.item_name} chip={`${l.quantity} ${l.unit}`} amount={money(l.amount)} />
          ))}
        </div>

        <div className="border-t border-rule pt-4 flex items-center gap-4">
          <CareIcon name="billing" size={52} />
          <span aria-hidden className="self-stretch border-l-2 border-rule" />
          <p className="text-[14px] leading-6 text-ink-2">費用佐證：此頁不保存確認。CareLink 費用記錄由托育事實與契約條款共同推算，保留版本紀錄，不取代正式發票或收據。</p>
        </div>

        <BottomSheet open={showEvidence} onClose={() => setShowEvidence(false)} title="計算依據">
          <dl className="rounded-card bg-well px-4 py-2 text-[16px]">
            {([
              ['契約托育到', ev.scheduled_end || '—'],
              ['實際接回', hasCheckout ? ev.actual_checkout : '還沒有紀錄'],
              ['逾時', `${ev.overtime_minutes ?? 0} 分鐘`],
              ['計費單位', `${ev.units ?? 0} 個，每個 ${money(ev.unit_rate ?? 0)}`],
              ['本筆金額', money(ev.overtime_fee ?? s.overtime_amount)],
              ['紀錄來源', SOURCE[ev.source_type || ''] || '確認後的接回紀錄'],
            ] as Array<[string, string]>).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-2 border-b border-rule last:border-b-0">
                <dt className="text-ink-2">{k}</dt><dd className="text-ink font-medium-ink text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 rounded-card bg-ok-soft text-ok px-4 py-3 text-[15px]">金額由契約規則與確認後的托育紀錄計算，AI 不參與費用決定。</p>
          {childId && <Link to={`/timeline${q}`} className="mt-3 inline-flex items-center gap-1 text-[15px] text-accent">到日誌看接回紀錄<Icon name="arrow_forward" size={16} /></Link>}
        </BottomSheet>
      </>
    );
  }

  return (
    <Page
      title="費用帳務"
      back
      plainBack
      center
      sticky={false}
      actions={<Link to={`/contract${q}`} className="text-[16px] text-ink font-medium-ink inline-flex items-center gap-1 whitespace-nowrap">目前契約<Icon name="arrow_forward" size={20} /></Link>}
    >
      <div className="border-t border-rule -mt-3 pt-4 flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <CareIcon name="nav-handoff" size={64} />
          <span aria-hidden className="self-stretch border-l-2 border-rule" />
          <div>
            <p className="text-[30px] leading-10 font-heavy text-ink">{y}年{m}月</p>
            <p className="text-[18px] text-ink-2 font-medium-ink">本月托育費</p>
          </div>
        </div>
        {body}
      </div>
    </Page>
  );
}

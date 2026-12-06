import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Card, CareIcon, EmptyState, ErrorState, LoadingState, Page } from '../components/ui';
import { useApi } from '../lib/useApi';

interface ContractData {
  contract_id: string;
  version_id: string;
  version_no: number;
  status: string;
  child_id: string;
  child_alias: string;
  caregiver_name: string | null;
  effective_from: string;
  effective_to: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  overtime_unit_minutes: number | null;
  overtime_unit_price: number | null;
  base_monthly_amount: number | null;
  content_hash: string | null;
}

const ymd = (iso: string) =>
  new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const money = (n: number) => `NT$${n.toLocaleString('en-US')}`;
const NOT_SET = <span className="text-ink-3">未填寫</span>;

/** One label | value line of a ruled table card. */
const TableRow: React.FC<{ label: string; children: React.ReactNode; narrow?: boolean }> = ({ label, children, narrow }) => (
  <div className={`grid ${narrow ? 'grid-cols-[7rem_1fr]' : 'grid-cols-[8.75rem_1fr]'} items-center gap-3 py-3.5 border-b border-rule last:border-b-0`}>
    <span className="text-[16px] text-ink-2 font-medium-ink pr-2 border-r-2 border-rule">{label}</span>
    <span className="text-[17px] text-ink min-w-0 break-words">{children}</span>
  </div>
);

export function ContractPage() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const childId = params.get('child_id') || params.get('childId') || user?.grants?.[0]?.childId || '';
  // Only a developer build, asked explicitly and with no child, may show the demo contract.
  const devDemo = Boolean(import.meta.env.DEV && params.get('demo') === 'true' && !childId);
  const { data: c, error, loading, reload } = useApi<ContractData>(
    childId ? `/api/children/${childId}/contract` : devDemo ? '/api/contracts/demo-showcase' : null,
  );

  let body: React.ReactNode;
  if (!childId && !devDemo) body = <ErrorState message="無法判斷是哪個孩子，請從首頁選擇孩子。" />;
  else if (loading) body = <LoadingState label="正在載入契約" />;
  else if (error?.status === 404) {
    body = <EmptyState title="還沒有建立托育契約" description="保母拍下紙本契約、填好金額後，這裡會顯示目前的版本。" />;
  } else if (error || !c) body = <ErrorState message={`無法載入契約：${error?.message || '沒有資料'}`} onRetry={reload} />;
  else {
    const unit = c.overtime_unit_minutes;
    const price = c.overtime_unit_price;
    body = (
      <>
        <h2 className="text-[26px] leading-9 font-heavy text-ink">目前契約</h2>
        {devDemo && <p role="status" className="text-[14px] text-accent">DEMO／合成資料</p>}

        <Card tone="sun" className="flex items-center gap-4 !p-5">
          <CareIcon name="billing" size={72} />
          <span aria-hidden className="self-stretch border-l-2 border-ink/15" />
          <div className="min-w-0">
            <p className="text-[21px] leading-8 font-heavy text-ink">日間托育服務契約書</p>
            <span className="mt-1.5 inline-flex h-8 items-center px-3.5 rounded-full bg-ok-chip text-ok text-[15px] font-medium-ink">
              {['ACTIVE', 'AGREED'].includes(c.status) ? '有效版本' : '草稿版本'}（v{c.version_no}）
            </span>
          </div>
        </Card>

        <Card tone="raised" className="!py-1 !px-4 border border-rule">
          <TableRow label="受託幼兒">{c.child_alias}</TableRow>
          <TableRow label="托育人員／機構">{c.caregiver_name || NOT_SET}</TableRow>
          <TableRow label="約定托育時間">{c.scheduled_start && c.scheduled_end ? `${c.scheduled_start}–${c.scheduled_end}` : NOT_SET}</TableRow>
          <TableRow label="常態月費">
            {c.base_monthly_amount !== null ? <><b className="text-[22px] font-heavy">{money(c.base_monthly_amount)}</b>／月</> : NOT_SET}
          </TableRow>
          <TableRow label="逾時計費標準">
            {unit && price !== null ? <>每{unit}分鐘 {money(price)}<span className="block text-[15px] text-ink-2">（不足以一單位計）</span></> : NOT_SET}
          </TableRow>
        </Card>

        <Card tone="ok" padded={false} className="overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-3">
            <CareIcon name="confirm" size={40} />
            <span aria-hidden className="h-7 border-l-2 border-ok/25" />
            <h3 className="text-[18px] font-heavy text-ink">契約版本與不可竄改資訊</h3>
          </div>
          <div className="bg-paper-raised rounded-card px-4 py-1 border border-rule">
            <TableRow narrow label="版本編號">ContractVersion v{c.version_no}.0</TableRow>
            <TableRow narrow label="有效期間"><span className="text-[15px] whitespace-nowrap">{ymd(c.effective_from)} 至 {c.effective_to ? ymd(c.effective_to) : '未定'}</span></TableRow>
            <TableRow narrow label="內容防偽指紋"><span className="block truncate text-[15px]" title={c.content_hash || ''}>{c.content_hash || '尚未產生'}</span></TableRow>
          </div>
        </Card>

        <div role="note" className="flex items-center gap-3 rounded-card bg-accent-soft px-5 py-4">
          <span aria-hidden className="w-9 h-9 shrink-0 rounded-full border-[2.5px] border-ink text-ink grid place-items-center font-heavy">i</span>
          <span aria-hidden className="h-7 border-l-2 border-ink/20" />
          <p className="text-[16px] text-ink font-medium-ink">契約版本檢視：此頁不保存確認。</p>
        </div>

        <p className="border-t border-rule pt-3 text-[13px] text-ink-2 leading-5">此頁顯示目前契約版本。CareLink 保留版本紀錄，不取代正式法律文件。</p>
      </>
    );
  }

  return (
    <Page title="托育服務契約" back backRule sticky={false}>
      <div className="border-t border-rule -mt-3 pt-4 flex flex-col gap-4">{body}</div>
    </Page>
  );
}

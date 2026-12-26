import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, Card, CareIcon, EmptyState, ErrorState, InlineAlert, LoadingState, Page } from '../components/ui';
import { MonthNav } from '../features/insights/InsightsHeader';
import { getCurrentMonthKey } from '../lib/calendar-utils';
import { useApi } from '../lib/useApi';

interface Summary { period: string; children: Array<{ id: string; name: string; has_birth_date: boolean; contract_photos: number; records: number; days: number }> }

const BRING = ['書面契約原本', '共同居住的人的名冊', '健康檢查證明', '在職訓練證明'];

/** One PDF for a home visit by the 居托中心: attendance, records, contract photos and the check sheet. */
export function VisitPackPage() {
  const { user, login } = useAuth();
  const current = getCurrentMonthKey();
  const [month, setMonth] = useState(current);
  const caregiver = Boolean(user?.grants?.some((g: { role?: string }) => g.role === 'CAREGIVER'));
  const res = useApi<Summary>(caregiver ? `/api/visit-pack/summary?month=${month}` : null);

  const body = () => {
    if (!user) return <EmptyState icon="login" title="請先登入" action={<Button onClick={login}>以 LINE 登入</Button>} />;
    if (!caregiver) return <EmptyState icon="lock" title="訪視資料由保母匯出" description="家長可以到「紀錄驗證」核對紀錄有沒有被修改過" />;
    const kids = res.data?.children || [];
    const missing = kids.flatMap((k) => [!k.has_birth_date && `${k.name}還沒填寫生日`, !k.contract_photos && `${k.name}還沒上傳契約照片`].filter(Boolean) as string[]);
    return (
      <>
        <section className="rounded-[22px] bg-sun-soft pl-5 pr-3 py-4 flex items-center gap-3">
          <div className="flex-1">
            <h2 className="text-[24px] leading-8 text-ink font-heavy">訪視資料整理成一份</h2>
            <p className="text-[15px] leading-6 text-ink-2 mt-1">出席、日常紀錄、用藥與健康、契約照片和驗證單，整理成一個 PDF</p>
          </div>
          <CareIcon name="journal" size={84} />
        </section>
        <MonthNav month={month} currentMonth={current} onChange={setMonth} />
        {res.error && !res.data ? <ErrorState message={`載入失敗：${res.error.message}`} onRetry={res.reload} /> : !res.data ? <LoadingState label="整理這個月的資料" rows={2} /> : (
          <>
            <ul aria-label="收錄的寶寶" className="rounded-[20px] bg-paper-raised border border-rule px-4 divide-y divide-rule">
              {kids.map((k) => (
                <li key={k.id} className="py-3 flex items-baseline justify-between gap-3">
                  <span className="text-[18px] text-ink font-medium-ink">{k.name}</span>
                  <span className="text-[15px] text-ink-2">來了 {k.days} 天，{k.records} 筆紀錄，契約 {k.contract_photos} 張</span>
                </li>
              ))}
            </ul>
            {missing.length > 0 && <InlineAlert tone="info" title="補上會更完整">{missing.join('、')}</InlineAlert>}
            <a href={`/api/visit-pack?month=${month}`} target="_blank" rel="noreferrer"
              className="h-14 rounded-full bg-sun text-ink text-[18px] font-medium-ink inline-flex items-center justify-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
              <CareIcon name="download" size={28} />下載訪視 PDF
            </a>
          </>
        )}
        <Card className="flex flex-col gap-2">
          <h2 className="text-[21px] text-ink font-heavy">這些要自己準備紙本</h2>
          <ul className="list-disc pl-5 text-[16px] leading-8 text-ink">{BRING.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="text-[15px] leading-6 text-ink-2">寶寶的本名和性別，請列印後在 PDF 的空格手寫</p>
        </Card>
        <p className="text-[14px] leading-6 text-ink-2">
          依《居家式托育服務提供者登記及管理辦法》第 18、19 條整理。PDF 裡有寶寶的個人資料，列印前請再檢查一次契約照片的個資有沒有遮好
        </p>
        <Link to="/ledger" className="text-[16px] text-accent font-medium-ink py-2 self-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">核對紀錄有沒有被修改過 ›</Link>
      </>
    );
  };
  return <Page title="訪視資料" back="/children" plainBack>{body()}</Page>;
}

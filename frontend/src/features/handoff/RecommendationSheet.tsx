import React, { useEffect, useRef, useState } from 'react';
import { BottomSheet, Button, EmptyState, ErrorState, Icon, LoadingState } from '../../components/ui';
import { api } from '../../lib/api';
import { textLink } from './TaskCard';
import { CommerceRecommendationResult, RecommendedOption, SupplyReminder, itemTitle } from './types';

/** One product as a line in a ruled list: what it is, price, why, and a link to the shop. */
const OptionRow: React.FC<{ opt: RecommendedOption }> = ({ opt }) => {
  const p = opt.product;
  const meta = [p.brand, p.merchant, p.estimatedDelivery].filter(Boolean).join('，');
  return (
    <li className="py-3 flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[16px] leading-6 text-ink min-w-0">{p.productName}</p>
        {opt.badge && <span className="text-[14px] text-ink-2 shrink-0">{opt.badge}</span>}
      </div>
      {meta && <p className="text-[14px] text-ink-2">{meta}</p>}
      <p className="text-[16px] text-ink">
        NT$ {p.price}
        {p.unitPrice != null && p.unitPriceUnit && <span className="ml-2 text-[14px] text-ink-2">每{p.unitPriceUnit} NT$ {p.unitPrice}</span>}
      </p>
      {opt.reason && <p className="text-[14px] text-ink-2">{opt.reason}</p>}
      <a href={p.url} target="_blank" rel="noopener noreferrer" className={`${textLink} self-start gap-1`}>
        到 {p.merchant} 查看<Icon name="open_in_new" size={16} />
      </a>
    </li>
  );
};

/** Shopping options for one supply task, loaded when the sheet opens. */
export const RecommendationSheet: React.FC<{ task: SupplyReminder | null; onClose: () => void }> = ({ task, onClose }) => {
  const [state, setState] = useState<{ loading: boolean; error: string | null; data: CommerceRecommendationResult | null }>({ loading: false, error: null, data: null });
  const [nonce, setNonce] = useState(0);
  const req = useRef(0);

  useEffect(() => {
    if (!task) return;
    const id = ++req.current;
    setState({ loading: true, error: null, data: null });
    api<CommerceRecommendationResult>(`/api/supply-reminders/${task.id}/recommendations`)
      .then((data) => { if (id === req.current) setState({ loading: false, error: null, data }); })
      .catch((e) => { if (id === req.current) setState({ loading: false, error: `購買選項載入失敗：${(e as Error).message}`, data: null }); });
    return () => { req.current++; };
  }, [task, nonce]);

  if (!task) return null;
  const options = state.data?.options || [];
  return (
    <BottomSheet
      open
      onClose={onClose}
      title={<>購買選項<span className="text-ink-3 text-[15px] ml-2">{itemTitle(task)}</span></>}
      footer={<Button variant="outline" block onClick={onClose}>關閉</Button>}
    >
      <div className="flex flex-col gap-3 pt-2">
        {state.loading ? <LoadingState label="載入購買選項" rows={2} />
          : state.error ? <ErrorState message={state.error} onRetry={() => setNonce((n) => n + 1)} />
          : options.length === 0 ? <EmptyState icon="search_off" title="目前找不到符合的商品" description="可以直接到常用的商店購買。" />
          : (
            <>
              <ul className="divide-y divide-rule border-y border-rule">
                {options.map((o) => <OptionRow key={o.product.id} opt={o} />)}
              </ul>
              <p className="text-[13px] text-ink-3 leading-relaxed">
                {state.data?.disclaimer || ''}只用品項與尺寸查詢，不會把孩子的姓名或照護紀錄給商家。CareLink 不代收款項。
              </p>
            </>
          )}
      </div>
    </BottomSheet>
  );
};

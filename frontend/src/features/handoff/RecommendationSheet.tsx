import React, { useEffect, useRef, useState } from 'react';
import { BottomSheet, Button, Card, Chip, EmptyState, ErrorState, Icon, IconBadge, LoadingState, Tone } from '../../components/ui';
import { api } from '../../lib/api';
import { CommerceRecommendationResult, RecommendedOption, SupplyReminder, itemTitle } from './types';

const badgeTone = (b: string): Tone => (b.includes('最快') ? 'primary' : b.includes('最低') || b.includes('單價') ? 'success' : 'tertiary');

const OptionCard: React.FC<{ opt: RecommendedOption }> = ({ opt }) => {
  const p = opt.product;
  return (
    <Card className="flex flex-col gap-3 shadow-none">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[16px] leading-6 text-on-surface">{p.productName}</p>
          <p className="text-[13px] text-on-surface-variant mt-0.5">{[p.brand, p.merchant, p.estimatedDelivery].filter(Boolean).join(' · ')}</p>
        </div>
        {opt.badge && <Chip tone={badgeTone(opt.badge)}>{opt.badge}</Chip>}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[20px] text-on-surface">NT$ {p.price}</span>
        {p.unitPrice != null && p.unitPriceUnit && <span className="text-[13px] text-on-surface-variant">每{p.unitPriceUnit} NT$ {p.unitPrice}</span>}
      </div>
      {opt.reason && <p className="text-[13px] text-on-surface-variant flex gap-1.5"><Icon name="lightbulb" size={16} className="mt-0.5" />{opt.reason}</p>}
      <a
        href={p.url}
        target="_blank"
        rel="noopener noreferrer"
        className="h-11 rounded-full bg-primary-fixed text-on-primary-fixed-variant text-[15px] inline-flex items-center justify-center gap-1.5 hover:bg-primary-fixed/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      >
        到 {p.merchant} 查看<Icon name="open_in_new" size={18} />
      </a>
    </Card>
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
      title={<>購買選項<span className="text-on-surface-variant text-[14px] ml-2">{itemTitle(task)}</span></>}
      icon={<IconBadge icon="shopping_bag" tone="tertiary" />}
      footer={<Button variant="outline" block onClick={onClose}>關閉</Button>}
    >
      <div className="flex flex-col gap-3 pt-2">
        {state.loading ? <LoadingState label="載入購買選項" rows={2} />
          : state.error ? <ErrorState message={state.error} onRetry={() => setNonce((n) => n + 1)} />
          : options.length === 0 ? <EmptyState icon="search_off" title="目前找不到符合的商品" description="可以直接到常用的商店購買。" />
          : (
            <>
              {options.map((o) => <OptionCard key={o.product.id} opt={o} />)}
              <p className="text-[12px] text-on-surface-variant leading-relaxed flex gap-1.5 px-1">
                <Icon name="verified_user" size={16} className="mt-0.5" />
                <span>{state.data?.disclaimer ? `${state.data.disclaimer} ` : ''}只用品項與尺寸查詢，不會把孩子的姓名或照護紀錄給商家；CareLink 不代收款項。</span>
              </p>
            </>
          )}
      </div>
    </BottomSheet>
  );
};

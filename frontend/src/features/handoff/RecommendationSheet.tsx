import React, { useEffect, useRef, useState } from 'react';
import { BottomSheet, Button, EmptyState, ErrorState, Icon, LoadingState } from '../../components/ui';
import { api } from '../../lib/api';
import { ShopLink, ShopLinks, itemTitle } from './types';

const GROUPS: Array<{ title: string; kinds: ShopLink['kind'][] }> = [
  { title: '比價', kinds: ['COMPARE'] },
  { title: '直接去商店找', kinds: ['SHOP'] },
  { title: '附近買得到', kinds: ['NEARBY'] },
];

/** Where to buy one item: price comparison, shops and pharmacies nearby. Opens in the browser. */
export const RecommendationSheet: React.FC<{ task: { id: string; item_name?: string; size?: string | null } | null; onClose: () => void }> = ({ task, onClose }) => {
  const [state, setState] = useState<{ loading: boolean; error: string | null; data: ShopLinks | null }>({ loading: false, error: null, data: null });
  const [nonce, setNonce] = useState(0);
  const req = useRef(0);
  const taskId = task?.id;

  useEffect(() => {
    if (!taskId) return;
    const id = ++req.current;
    setState({ loading: true, error: null, data: null });
    api<ShopLinks>(`/api/supply-reminders/${taskId}/recommendations`)
      .then((data) => { if (id === req.current) setState({ loading: false, error: null, data }); })
      .catch((e) => { if (id === req.current) setState({ loading: false, error: `購買選項載入失敗：${(e as Error).message}`, data: null }); });
    return () => { req.current++; };
  }, [taskId, nonce]);

  if (!task) return null;
  const links = state.data?.links || [];
  const name = task.item_name || state.data?.itemCategory;
  // The server puts nearby shops first when the item is needed soon: keep its order.
  const groups = GROUPS.map((g) => ({ ...g, links: links.filter((l) => g.kinds.includes(l.kind)) })).filter((g) => g.links.length)
    .sort((a, b) => links.indexOf(a.links[0]) - links.indexOf(b.links[0]));
  return (
    <BottomSheet
      open
      onClose={onClose}
      title={<>購買選項{name && <span className="text-ink-3 text-[15px] ml-2">{itemTitle({ item_name: name, size: task.size ?? state.data?.size })}</span>}</>}
      footer={<Button variant="outline" block onClick={onClose}>關閉</Button>}
    >
      <div className="flex flex-col gap-4 pt-2">
        {state.loading ? <LoadingState label="載入購買選項" rows={2} />
          : state.error ? <ErrorState message={state.error} onRetry={() => setNonce((n) => n + 1)} />
          : links.length === 0 ? <EmptyState icon="search_off" title="目前找不到購買選項" description="可以直接到常用的商店購買" />
          : (
            <>
              {groups.map((g) => (
                <section key={g.title} aria-label={g.title} className="flex flex-col gap-2">
                  <h3 className="text-[18px] text-ink font-medium-ink">{g.title}</h3>
                  <ul className="rounded-[20px] bg-paper-raised border border-rule px-4 divide-y divide-rule">
                    {g.links.map((l) => (
                      <li key={l.url}>
                        <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-h-[60px] py-2.5 flex items-center gap-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink">
                          <span className="flex-1 min-w-0">
                            <span className="block text-[17px] text-ink">{l.name}</span>
                            <span className="block text-[14px] leading-6 text-ink-2">{l.hint}</span>
                          </span>
                          <Icon name="open_in_new" size={18} className="text-ink-2" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <p className="text-[14px] text-ink-2 leading-6">
                {state.data?.disclaimer}。只會用「{state.data?.query}」去找，不會把寶寶的名字或照護紀錄給商家
              </p>
            </>
          )}
      </div>
    </BottomSheet>
  );
};

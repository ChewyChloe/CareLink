import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button, ChildAvatar, EmptyState, ErrorState, IconButton, LoadingState, Page } from '../components/ui';
import { getTodayKey } from '../lib/calendar-utils';
import { cx } from '../lib/cx';
import { useApi } from '../lib/useApi';
import { CommentsSection } from '../features/timeline/CommentsSection';
import { DateNav } from '../features/timeline/DateNav';
import { DayLog } from '../features/timeline/DayLog';
import { previewChild, previewItemsFor } from '../features/timeline/preview';
import { isGuardianRole, TimelineChild } from '../features/timeline/types';

interface MeResponse { grants?: Array<{ childId: string; childAlias?: string; role: string; scopes?: string[] }> }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Daily log: what happened to one child on one day, read mostly by parents. */
export function TimelinePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const todayKey = getTodayKey();
  const dateParam = params.get('date');
  const date = dateParam && DATE_RE.test(dateParam) ? dateParam : todayKey;
  const isToday = date === todayKey;

  const isPreview = !user && (params.get('preview') === 'true' || params.get('demo') === 'true');
  const me = useApi<MeResponse>(isPreview ? null : '/api/me');

  const children: TimelineChild[] = useMemo(
    () => isPreview
      ? [previewChild]
      : (me.data?.grants || []).map((g) => ({ id: g.childId, displayAlias: g.childAlias || '未命名', role: g.role, scopes: g.scopes || [] })),
    [isPreview, me.data],
  );
  const child = children.find((c) => c.id === params.get('child_id')) || children[0];
  const previewItems = useMemo(() => previewItemsFor(date), [date]);

  const asGuardian = !isPreview && isGuardianRole(child?.role);
  const canWrite = Boolean(child?.scopes.includes('CARE_WRITE'));

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: key === 'child_id' });
  };
  const goEntry = () => navigate(`/entry?child_id=${child?.id || ''}`);
  const goCalendar = () => {
    const p = new URLSearchParams({ date });
    if (child && child.id !== previewChild.id) p.set('child_id', child.id);
    if (isPreview) p.set('preview', 'true');
    navigate(`/calendar?${p.toString()}`);
  };

  const header = (
    <div className="flex flex-col gap-3">
      {children.length > 1 && (
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1" role="tablist" aria-label="選擇孩子">
          {children.map((c) => (
            <button key={c.id} role="tab" aria-selected={c.id === child?.id} onClick={() => setParam('child_id', c.id)} className={cx('shrink-0 h-9 pl-1 pr-3.5 rounded-full flex items-center gap-2 text-[14px] border transition', c.id === child?.id ? 'bg-primary-fixed border-primary text-on-primary-fixed-variant' : 'bg-surface-container-lowest border-surface-container-high text-on-surface')}>
              <ChildAvatar name={c.displayAlias} size={28} />{c.displayAlias}
            </button>
          ))}
        </div>
      )}
      <DateNav date={date} todayKey={todayKey} onChange={(d) => setParam('date', d)} />
    </div>
  );

  const body = () => {
    if (!isPreview && me.loading) return <LoadingState label="載入孩子資料" rows={4} />;
    if (!isPreview && me.error) {
      return <ErrorState message={me.error.status === 401 ? '登入已過期，請重新登入' : `無法取得孩子資料：${me.error.message}`} onRetry={me.reload} />;
    }
    if (!child) return <EmptyState icon="child_care" title="還沒有可以查看的孩子" description="建立孩子資料或接受照護邀請後，日誌會出現在這裡。" />;
    return (
      <>
        <DayLog
          key={`${child.id}:${date}`}
          childId={child.id}
          childName={child.displayAlias}
          date={date}
          isToday={isToday}
          isPreview={isPreview}
          previewItems={previewItems}
          asGuardian={asGuardian}
          canWrite={canWrite}
          onAdd={goEntry}
        />
        <CommentsSection
          key={child.id}
          childId={child.id}
          userId={user?.id}
          canComment={!isPreview && isGuardianRole(child.role)}
          isPreview={isPreview}
        />
      </>
    );
  };

  return (
    <Page
      title={child ? `${child.displayAlias}的日誌` : '日誌'}
      actions={
        <>
          <IconButton icon="calendar_month" label="月曆" onClick={goCalendar} />
          {child && canWrite && <Button size="sm" icon="add" onClick={goEntry}>記一筆</Button>}
        </>
      }
      headerExtra={child ? header : undefined}
    >
      {body()}
    </Page>
  );
}

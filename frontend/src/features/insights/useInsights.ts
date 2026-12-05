import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { useApi } from '../../lib/useApi';
import { getCurrentMonthKey } from '../../lib/calendar-utils';
import { DATE_RE, MONTH_RE } from './month';

export interface InsightsChild {
  id: string;
  nickname: string;
  ageText?: string;
  avatarUrl?: string | null;
}

export type InsightsView = 'calendar' | 'reports';

const PREVIEW_CHILDREN: InsightsChild[] = [
  { id: 'demo_ty', nickname: '湯圓', ageText: '1歲3個月' },
  { id: 'demo_xm', nickname: '小米', ageText: '10個月' },
];

export const isDemoChild = (id?: string) => Boolean(id && id.startsWith('demo_'));

/**
 * Shared state for the calendar and report pages: who is selected, which month,
 * and whether this is the synthetic preview. Child and month live in the URL so the
 * two views can link to each other without losing the user's place.
 */
export function useInsights() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const isPreview = !user && (params.get('preview') === 'true' || params.get('demo') === 'true');

  const overview = useApi<{ children?: InsightsChild[] }>(isPreview ? null : '/api/children/overview');
  const children: InsightsChild[] = isPreview
    ? PREVIEW_CHILDREN
    : (overview.data?.children || []).map((c) => ({ id: c.id, nickname: c.nickname, ageText: c.ageText, avatarUrl: c.avatarUrl }));
  const child = children.find((c) => c.id === params.get('child_id')) || children[0];

  const currentMonth = getCurrentMonthKey();
  const monthParam = params.get('month');
  const dateParam = params.get('date');
  const month = monthParam && MONTH_RE.test(monthParam)
    ? monthParam
    : dateParam && DATE_RE.test(dateParam) ? dateParam.slice(0, 7) : currentMonth;

  const update = useCallback((patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k); else next.set(k, v);
    }
    setParams(next, { replace: true });
  }, [params, setParams]);

  const setMonth = (m: string) => update({ month: m === currentMonth ? null : m });
  const selectChild = (id: string) => update({ child_id: id });

  /** Link to the other view, keeping child, month and preview flags. */
  const hrefFor = (view: InsightsView) => {
    const next = new URLSearchParams();
    if (child) next.set('child_id', child.id);
    if (month !== currentMonth) next.set('month', month);
    if (isPreview) next.set(params.get('demo') === 'true' ? 'demo' : 'preview', 'true');
    const qs = next.toString();
    return `/${view}${qs ? `?${qs}` : ''}`;
  };

  return {
    isPreview,
    childrenLoading: !isPreview && overview.loading,
    childrenError: isPreview ? null : overview.error,
    reloadChildren: overview.reload,
    children,
    child,
    month,
    currentMonth,
    setMonth,
    selectChild,
    hrefFor,
    selectedDate: dateParam && DATE_RE.test(dateParam) ? dateParam : null,
  };
}

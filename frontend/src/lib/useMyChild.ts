import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export interface MyChild { id: string; name: string; caregiver: boolean }

/** The children this person can see and the one picked in the address, for pages about one child. */
export function useMyChild() {
  const { user, login } = useAuth();
  const [params, setParams] = useSearchParams();
  const byId = new Map<string, MyChild>();
  for (const g of user?.grants || []) {
    const had = byId.get(g.childId);
    byId.set(g.childId, { id: g.childId, name: g.childAlias || '寶寶', caregiver: had?.caregiver || g.role === 'CAREGIVER' });
  }
  const kids = [...byId.values()];
  const child = kids.find((k) => k.id === params.get('child_id')) || kids[0];
  const select = (id: string) => { const p = new URLSearchParams(params); p.set('child_id', id); setParams(p, { replace: true }); };
  return { user, login, kids, child, select };
}

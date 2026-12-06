/** Words for 托育安排, shared by the API, the LINE push and tests. */
export const ARRANGEMENT_KINDS = ['TEMP', 'OVERTIME', 'NIGHT'] as const;
export type ArrangementKind = (typeof ARRANGEMENT_KINDS)[number];

export const KIND_LABEL: Record<ArrangementKind, string> = { TEMP: '臨托', OVERTIME: '延托', NIGHT: '夜托' };
export const ROLE_LABEL: Record<string, string> = { GUARDIAN: '家長', CAREGIVER: '保母' };

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** One line: "12/6 延托，19:00 接" / "12/7 臨托 09:00–15:00" / "12/6 夜托 19:00 起，隔天 07:00 接". */
export function describeArrangement(a: { care_date: string; kind: string; start_time?: string | null; end_time?: string | null }): string {
  const d = md(a.care_date);
  switch (a.kind) {
    case 'OVERTIME':
      return `${d} 延托${a.end_time ? `，${a.end_time} 接` : ''}`;
    case 'NIGHT':
      return `${d} 夜托${a.start_time ? ` ${a.start_time} 起` : ''}${a.end_time ? `，隔天 ${a.end_time} 接` : ''}`;
    default:
      return `${d} 臨托${a.start_time || a.end_time ? ` ${a.start_time || ''}–${a.end_time || ''}` : ''}`;
  }
}

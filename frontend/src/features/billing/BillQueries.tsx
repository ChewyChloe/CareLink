import React, { useState } from 'react';
import { BottomSheet, Button, TextArea } from '../../components/ui';
import { cx } from '../../lib/cx';
import { BillLine, BillQuery, money } from './types';

const day = (iso: string) => new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' }).format(new Date(iso));
const STATE: Record<BillQuery['status'], { text: string; className: string }> = {
  OPEN: { text: '等保母回覆', className: 'bg-accent-soft text-accent' },
  ANSWERED: { text: '保母已回覆', className: 'bg-sun-mid text-ink' },
  CLOSED: { text: '已解決', className: 'bg-ok-soft text-ok' },
};

/** What was asked about lines of this bill, each with its answer and where it stands. */
export const BillQueries: React.FC<{
  queries: BillQuery[]; busy: boolean;
  onAnswer: (id: string, answer: string) => Promise<boolean>;
  onClose: (id: string) => void;
}> = ({ queries, busy, onAnswer, onClose }) => {
  const [answering, setAnswering] = useState<BillQuery | null>(null);
  const [text, setText] = useState('');
  if (!queries.length) return null;
  return (
    <section aria-labelledby="bill-queries" className="flex flex-col gap-2">
      <h2 id="bill-queries" className="text-[20px] font-heavy text-ink">對帳單的疑問</h2>
      <ul className="rounded-[22px] bg-paper-raised border border-rule px-4">
        {queries.map((q, i) => (
          <li key={q.id} className={cx('py-3 flex flex-col gap-2', i > 0 && 'dash-rule bg-top')}>
            <div className="flex items-center gap-2">
              <span className="flex-1 min-w-0 text-[17px] text-ink">{q.line_label}{q.line_amount !== null && `　${money(q.line_amount)}`}</span>
              <span className={cx('inline-flex h-7 items-center px-3 rounded-full text-[13px] whitespace-nowrap', STATE[q.status].className)}>{STATE[q.status].text}</span>
            </div>
            <p className="text-[16px] text-ink"><span className="text-ink-2 text-[14px]">家長 {day(q.asked_at)}　</span>{q.question}</p>
            {q.answer && <p className="text-[16px] text-ink rounded-[14px] bg-well px-3 py-2"><span className="text-ink-2 text-[14px]">保母 {q.answered_at ? day(q.answered_at) : ''}　</span>{q.answer}</p>}
            {q.can_answer && <Button size="sm" variant="tonal" className="self-start" onClick={() => { setAnswering(q); setText(q.answer || ''); }}>{q.answer ? '修改回覆' : '回覆'}</Button>}
            {q.can_close && <Button size="sm" variant="tonal" className="self-start" disabled={busy} onClick={() => onClose(q.id)}>{q.answer ? '清楚了' : '不用詢問了'}</Button>}
          </li>
        ))}
      </ul>
      <BottomSheet open={!!answering} onClose={() => setAnswering(null)} title={answering ? `回覆：${answering.line_label}` : ''}
        footer={<Button block size="lg" loading={busy} disabled={!text.trim()} onClick={async () => { if (answering && await onAnswer(answering.id, text.trim())) setAnswering(null); }}>送出回覆</Button>}>
        {answering && (
          <div className="flex flex-col gap-3">
            <p className="text-[16px] text-ink">{answering.question}</p>
            <TextArea aria-label="回覆" rows={4} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} placeholder="例如：離開紀錄是 18:40" />
            <p className="text-[14px] text-ink-2">如果紀錄有誤，到日誌修改後重新送出帳單，家長會看到新的</p>
          </div>
        )}
      </BottomSheet>
    </section>
  );
};

/** The parent's sheet for asking about one line. */
export const AskSheet: React.FC<{ line: BillLine | null; busy: boolean; onClose: () => void; onAsk: (text: string) => void }> = ({ line, busy, onClose, onAsk }) => {
  const [text, setText] = useState('');
  React.useEffect(() => { setText(''); }, [line?.key]);
  return (
    <BottomSheet open={!!line} onClose={onClose} title="這筆有疑問"
      footer={<Button block size="lg" loading={busy} disabled={!text.trim()} onClick={() => onAsk(text.trim())}>詢問保母</Button>}>
      {line && (
        <div className="flex flex-col gap-3">
          <div className="rounded-[16px] bg-well px-3 py-2">
            <div className="flex justify-between gap-3 text-[17px] text-ink"><span>{line.label}</span><span className="whitespace-nowrap">{line.amount === null ? '待設定' : money(line.amount)}</span></div>
            {line.detail && <p className="text-[14px] text-ink-2">{line.detail}</p>}
          </div>
          <TextArea aria-label="想詢問什麼" rows={4} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} placeholder="例如：那天我記得 18:20 就到了" />
          <p className="text-[14px] text-ink-2">保母會收到 LINE，回覆後你也會收到。疑問和回覆都會留在這張帳單上</p>
        </div>
      )}
    </BottomSheet>
  );
};

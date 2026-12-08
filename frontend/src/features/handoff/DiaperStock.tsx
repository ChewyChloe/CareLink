import React from 'react';
import { CareIcon } from '../../components/ui';

/**
 * Diaper forecast: worked out from the diaper changes recorded, with a 交班 reminder when they
 * run low. Not open yet, so this only says what is coming.
 */
export const DiaperStock: React.FC = () => (
  <section aria-labelledby="diaper-h" className="rounded-[20px] bg-paper-raised border border-rule p-4 flex items-center gap-3 opacity-80">
    <span className="w-12 h-12 rounded-full bg-sky-soft flex items-center justify-center shrink-0" aria-hidden><CareIcon name="diaper" size={36} /></span>
    <div className="flex-1 min-w-0">
      <h3 id="diaper-h" className="text-[18px] text-ink font-medium-ink">尿布用完預測</h3>
      <p className="text-[15px] leading-6 text-ink-2">依換尿布紀錄推算哪天用完，快沒了自動提醒家長帶。</p>
    </div>
    <span className="shrink-0 rounded-full bg-well px-3 py-1 text-[14px] text-ink-2">尚未開放</span>
  </section>
);

import React, { createContext, useCallback, useContext, useState } from 'react';
import { cx } from '../../lib/cx';
import { Icon } from './Icon';

type ToastTone = 'success' | 'error' | 'info';
interface ToastItem { id: number; message: string; tone: ToastTone }
const ToastContext = createContext<(message: string, tone?: ToastTone) => void>(() => {});

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const show = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, message, tone }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="fixed left-0 right-0 top-[calc(env(safe-area-inset-top)+12px)] z-[80] flex flex-col items-center gap-2 pointer-events-none px-4" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className={cx(
            'pointer-events-auto max-w-sm w-fit flex items-center gap-2 rounded-full px-4 py-2.5 text-[14px] shadow-raised animate-[sheetUp_200ms_ease-out]',
            t.tone === 'error' ? 'bg-error text-on-error' : 'bg-inverse-surface text-inverse-on-surface',
          )}>
            <Icon name={t.tone === 'error' ? 'error' : t.tone === 'info' ? 'info' : 'check_circle'} size={18} />
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

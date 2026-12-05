import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';

/** Shown while the device is offline so people know why nothing loads or saves. */
export const OfflineBanner: React.FC = () => {
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="fixed top-0 inset-x-0 z-[70] pt-safe bg-inverse-surface text-inverse-on-surface">
      <p className="max-w-2xl mx-auto px-4 py-2 text-[13px] flex items-center gap-2"><Icon name="wifi_off" size={16} />目前離線，恢復連線後再送出紀錄</p>
    </div>
  );
};

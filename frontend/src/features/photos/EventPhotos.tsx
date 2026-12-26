import React, { useState } from 'react';
import { useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { PhotoGrid } from './PhotoGrid';
import { uploadPhoto } from './photos';

export const MAX_EVENT_PHOTOS = 6;

/** The photos on one record, with adding and removing. Sends them one at a time. */
export const EventPhotos: React.FC<{ eventId: string; ids: string[]; canAdd: boolean; onChanged: () => void }> = ({ eventId, ids, canAdd, onChanged }) => {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    setBusy(true);
    let sent = 0;
    try {
      for (const f of files) { await uploadPhoto(`/api/care-events/${eventId}/photos`, f); sent++; }
      toast(`已加上 ${sent} 張照片`);
    } catch (e) {
      toast(sent ? `加上 ${sent} 張，其他沒有上傳成功：${(e as Error).message}` : (e as Error).message);
    } finally { setBusy(false); if (sent) onChanged(); }
  };
  const remove = async (id: string) => {
    try { await api(`/api/care-events/${eventId}/photos/${id}`, { method: 'DELETE' }); toast('已刪除照片'); onChanged(); }
    catch (e) { toast((e as Error).message); }
  };
  if (!ids.length && !canAdd) return null;
  return <PhotoGrid ids={ids} label="這筆紀錄的照片" size="sm" max={MAX_EVENT_PHOTOS} busy={busy} onAdd={canAdd ? add : undefined} onRemove={canAdd ? remove : undefined} />;
};

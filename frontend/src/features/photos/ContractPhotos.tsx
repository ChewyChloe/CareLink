import React, { useState } from 'react';
import { InlineAlert, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { PhotoGrid } from './PhotoGrid';
import { uploadPhoto } from './photos';

export interface ContractPhotosResponse { photos: Array<{ id: string; created_at: string }>; can_edit: boolean; enabled: boolean }

/** Photos of the paper contract: the caregiver adds every page, the parent compares them with the plan. */
export const ContractPhotos: React.FC<{ childId: string; onChanged?: () => void }> = ({ childId, onChanged }) => {
  const toast = useToast();
  const res = useApi<ContractPhotosResponse>(`/api/children/${childId}/contract-photos`);
  const [busy, setBusy] = useState(false);
  const d = res.data;
  if (!d || !Array.isArray(d.photos)) return null;
  const add = async (files: File[]) => {
    setBusy(true);
    let sent = 0;
    try {
      for (const f of files) { res.setData(await uploadPhoto<ContractPhotosResponse>(`/api/children/${childId}/contract-photos`, f)); sent++; }
      toast(`已加上 ${sent} 張契約照片`);
    } catch (e) {
      toast(sent ? `加上 ${sent} 張，其他沒有上傳成功：${(e as Error).message}` : (e as Error).message);
    } finally { setBusy(false); if (sent) onChanged?.(); }
  };
  const remove = async (id: string) => {
    try { res.setData(await api<ContractPhotosResponse>(`/api/children/${childId}/contract-photos/${id}`, { method: 'DELETE' })); toast('已刪除'); onChanged?.(); }
    catch (e) { toast((e as Error).message); }
  };
  return (
    <section aria-labelledby="contract-photos" className="rounded-[22px] bg-paper-raised border border-rule px-4 py-4 flex flex-col gap-3">
      <h2 id="contract-photos" className="text-[19px] text-ink font-heavy">紙本契約照片</h2>
      {d.can_edit && <p className="text-[14px] text-ink-2">拍攝契約的每一頁，家長可以對照核對。新增或刪除照片後，家長要重新核對</p>}
      {d.can_edit && <p className="text-[14px] text-ink-2">上傳時會自動把姓名、身分證字號、電話、地址、帳號、簽名等個資打上馬賽克，只存遮好的照片，原圖不留</p>}
      {busy && <p role="status" className="text-[14px] text-ink-2">正在遮個資，一張大約要十幾秒…</p>}
      {!d.can_edit && !d.photos.length && <p className="text-[15px] text-ink-2">{d.enabled ? '保母還沒上傳契約照片' : '還不能上傳照片'}</p>}
      {(d.photos.length > 0 || d.can_edit) && (
        <PhotoGrid ids={d.photos.map((p) => p.id)} label="契約照片" max={12} busy={busy} onAdd={d.can_edit ? add : undefined} onRemove={d.can_edit ? remove : undefined} />
      )}
      {!d.enabled && d.photos.length === 0 && <InlineAlert tone="info">照片儲存還沒設定好，設定後就能上傳契約照片</InlineAlert>}
    </section>
  );
};

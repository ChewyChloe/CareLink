import React, { useState } from 'react';
import { Button, Card, useToast } from '../../components/ui';
import { liffService } from '../../lib/liff/liff';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  return false;
}

/** The freshly created invitation link. The server shows it only once. */
export const InviteLinkCard: React.FC<{ url: string; childName: string; who?: string; shareText?: string }> = ({ url, childName, who = '家長', shareText }) => {
  const toast = useToast();
  const [sharing, setSharing] = useState(false);

  const copy = async () => {
    if (await copyText(url)) toast('已複製邀請連結');
    else toast('無法自動複製，請長按連結手動複製', 'error');
  };
  const share = async () => {
    setSharing(true);
    try {
      const r = await liffService.shareInvitation(url, childName, shareText);
      if (r.shared) toast('已在 LINE 傳送邀請');
      else if (r.fallbackToCopy) {
        if (await copyText(url)) toast('這裡無法直接分享，已改為複製連結', 'info');
        else toast('無法分享或複製，請長按連結手動複製', 'error');
      }
    } finally { setSharing(false); }
  };

  return (
    <Card as="section" tone="ok" aria-label="新的邀請連結" className="flex flex-col gap-3">
      <div>
        <h2 className="text-[20px] text-ink font-heavy">邀請連結已建立</h2>
        <p className="text-[14px] text-ink-2">連結只會顯示這一次，請直接傳給你要邀請的{who}</p>
      </div>
      <a href={url} className="block rounded-2xl bg-paper-raised px-3 py-2.5 text-[14px] text-ink-2 break-all select-all">{url}</a>
      <div className="flex flex-wrap gap-2">
        <Button onClick={share} loading={sharing}>用 LINE 傳送</Button>
        <Button variant="tonal" onClick={copy}>複製連結</Button>
      </div>
    </Card>
  );
};

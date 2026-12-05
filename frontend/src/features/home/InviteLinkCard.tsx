import React, { useState } from 'react';
import { Button, Card, Icon, useToast } from '../../components/ui';
import { liffService } from '../../lib/liff/liff';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  return false;
}

/** The freshly created invitation link. The server shows it only once. */
export const InviteLinkCard: React.FC<{ url: string; childName: string }> = ({ url, childName }) => {
  const toast = useToast();
  const [sharing, setSharing] = useState(false);

  const copy = async () => {
    if (await copyText(url)) toast('已複製邀請連結');
    else toast('無法自動複製，請長按連結手動複製', 'error');
  };
  const share = async () => {
    setSharing(true);
    try {
      const r = await liffService.shareInvitation(url, childName);
      if (r.shared) toast('已在 LINE 傳送邀請');
      else if (r.fallbackToCopy) {
        if (await copyText(url)) toast('這裡無法直接分享，已改為複製連結', 'info');
        else toast('無法分享或複製，請長按連結手動複製', 'error');
      }
    } finally { setSharing(false); }
  };

  return (
    <Card className="flex flex-col gap-3 border-primary/40 bg-primary-fixed/30">
      <div className="flex items-start gap-2">
        <Icon name="link" size={20} className="text-primary mt-0.5" />
        <div className="min-w-0">
          <p className="text-[17px] text-on-surface">邀請連結已建立</p>
          <p className="text-[13px] text-on-surface-variant">連結只會顯示這一次，請直接傳給你要邀請的保母。</p>
        </div>
      </div>
      <a href={url} className="block rounded-2xl bg-surface-container-lowest border border-surface-container-high px-3 py-2.5 text-[13px] text-on-surface-variant break-all select-all">{url}</a>
      <div className="grid grid-cols-2 gap-2">
        <Button icon="send" onClick={share} loading={sharing}>用 LINE 傳送</Button>
        <Button variant="outline" icon="content_copy" onClick={copy}>複製連結</Button>
      </div>
    </Card>
  );
};

'use client';

import { useState } from 'react';
import { Share2 } from 'lucide-react';
import styles from './PublicPage.module.css';

/** 휴대폰에서는 공유 창을, 공유 창이 없으면 주소 복사를 쓴다. */
export default function SharePage({ title, path }: { title: string; path: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const url = `https://joobi.kr${path}`;
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; }
      catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); setStatus('copied'); }
    catch { setStatus('failed'); }
  };
  return (
    <div className={styles.share}>
      <button type="button" onClick={share} className={styles.shareButton}><Share2 size={16} aria-hidden="true" /> 친구에게 보내기</button>
      <span role="status">{status === 'copied' ? '주소를 복사했어요.' : status === 'failed' ? `주소를 복사하지 못했어요. ${url}` : ''}</span>
    </div>
  );
}

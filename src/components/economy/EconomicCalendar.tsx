'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { isGuideId } from '@/lib/guideNotebook';
import OverlayCloseButton from '@/components/ui/OverlayCloseButton';
import overlay from '@/components/ui/OverlayHeader.module.css';
import styles from './EconomicCalendar.module.css';

// Mounted on every page so it can answer 'open-economic-calendar'; the contents load on first open.
const EconomicCalendarContent = dynamic(() => import('./EconomicCalendarContent').then(module => module.EconomicCalendarContent), {
  loading: () => <p role="status" className={styles.muted}>경제 일정을 불러오고 있어요…</p>,
});

export default function EconomicCalendar() {
  const ref=useRef<HTMLDialogElement>(null);
  const titleRef=useRef<HTMLHeadingElement>(null);
  const [focusKey,setFocusKey]=useState<string>();
  const [open,setOpen]=useState(false);
  useEffect(() => {
    const show = (event: Event) => {
      setFocusKey((event as CustomEvent).detail?.key);
      setOpen(true);
      if (!ref.current?.open) ref.current?.showModal();
      titleRef.current?.focus({ preventScroll: true });
    };
    const openGuide = (event: Event) => {
      if (isGuideId((event as CustomEvent).detail?.id) && ref.current?.open) ref.current.close();
    };
    window.addEventListener('open-economic-calendar', show);
    window.addEventListener('open-market-guide', openGuide);
    return () => {
      window.removeEventListener('open-economic-calendar', show);
      window.removeEventListener('open-market-guide', openGuide);
    };
  }, []);
  return <dialog ref={ref} className={styles.dialog} aria-labelledby="economic-calendar-title" onClose={()=>setOpen(false)} onClick={e=>{if(e.target===ref.current)ref.current.close();}}><header className={overlay.header}><div className={overlay.titleBlock}><h2 id="economic-calendar-title" className={overlay.title} ref={titleRef} tabIndex={-1}>경제 일정</h2></div><OverlayCloseButton label="경제 일정 닫기" onClick={()=>ref.current?.close()} /></header><div className={styles.body}>{open&&<EconomicCalendarContent key={focusKey||'all'} focusKey={focusKey}/>}</div></dialog>;
}

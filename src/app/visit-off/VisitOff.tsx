'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import appUI from '@/components/ui/AppUI.module.css';
import { countAgain, stopCounting, type StopResult } from '@/lib/visitsOff';
import styles from '../not-found.module.css';

type Shown = StopResult | 'working' | 'counting';
const COPY: Record<Shown, { title: string; body: string }> = {
  working: { title: '방문 수에서 빼고 있어요', body: '잠시만 기다려 주세요.' },
  off: { title: '이 브라우저를 방문 수에서 뺐어요', body: '지난 방문도 이용 현황에서 빠져요. 주비는 그대로 쓸 수 있어요.' },
  past_left: { title: '앞으로의 방문만 뺐어요', body: '지난 방문은 아직 이용 현황에 남아 있어요. 잠시 뒤 이 화면을 다시 열어 주세요.' },
  blocked: { title: '방문 수에서 빼지 못했어요', body: '이 브라우저는 사이트가 정보를 저장하지 못하게 되어 있어요. 브라우저 설정에서 쿠키와 사이트 데이터를 허용한 뒤 다시 열어 주세요.' },
  counting: { title: '이 브라우저를 다시 방문 수에 넣었어요', body: '지금부터 여는 화면은 방문 수에 들어가요.' },
};

/** 여는 것만으로 이 브라우저를 방문 수에서 뺀다. 자동으로 여는 컴퓨터에서는 누를 사람이 없을 수 있다. */
export default function VisitOff() {
  const [shown, setShown] = useState<Shown>('working');
  useEffect(() => { void stopCounting().then(setShown); }, []);
  const { title, body } = COPY[shown];
  const stopped = shown === 'off' || shown === 'past_left';
  return (
    <main className={styles.page}>
      <div role="status">
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.body}>{body}</p>
      </div>
      <div className={styles.actions}>
        <Link href="/" className={appUI.primaryButton}>홈으로 가기</Link>
        {stopped && <button type="button" className={appUI.secondaryButton} onClick={() => { countAgain(); setShown('counting'); }}>다시 세기</button>}
        {shown === 'counting' && <button type="button" className={appUI.secondaryButton} onClick={() => { void stopCounting().then(setShown); }}>방문 수에서 빼기</button>}
      </div>
    </main>
  );
}

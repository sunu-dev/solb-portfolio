import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import appUI from '../components/ui/AppUI.module.css';
import styles from './not-found.module.css';

export const metadata: Metadata = {
  title: '페이지를 찾을 수 없어요 | 주비',
  robots: { index: false, follow: false },
};

/** Korean, on-brand 404 instead of Next's default English page (2026-12-08 review). */
export default function NotFound() {
  return (
    <main className={styles.page}>
      <Image src="/illustrations/joobi/sprout-avatar-v1.png" alt="" width={96} height={96} priority />
      <h1 className={styles.title}>찾는 페이지가 없어요</h1>
      <p className={styles.body}>주소가 바뀌었거나 없어진 페이지예요. 홈에서 다시 시작해 주세요.</p>
      <div className={styles.actions}>
        <Link href="/" className={appUI.primaryButton}>홈으로 가기</Link>
        <Link href="/help" className={appUI.secondaryButton}>도움말</Link>
      </div>
    </main>
  );
}

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import JoobiLockup from '@/components/brand/JoobiLockup';
import JsonLd from './JsonLd';
import SiteFooter from './SiteFooter';
import styles from './PublicPage.module.css';

export interface Crumb { name: string; path: string }

/**
 * 검색이나 공유 링크로 바로 들어오는 화면의 틀(주식 일정·용어 사전·계산기). 소개 화면(/about)과 같은 모양을 쓴다.
 * 본문은 서버가 만든 HTML에 모두 들어 있어야 한다. 검색 엔진은 화면을 그린 뒤에 불러오는 글을 읽지 못할 때가 많다.
 * wide: 본문이 화면 끝까지 닿는 화면(새해 첫 장). 현재 위치 줄과 좌우 여백을 두지 않고, 안에서 직접 맞춘다.
 */
export default function PublicPage({ trail, wide = false, children }: { trail: Crumb[]; wide?: boolean; children: ReactNode }) {
  const crumbs = [{ name: '주비', path: '/about' }, ...trail];
  return (
    <div className={styles.page}>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, name: crumb.name, item: `https://joobi.kr${crumb.path}` })),
      }} />
      <a href="#content" className={styles.skipLink}>본문으로 바로가기</a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" prefetch={false} className={styles.brand} aria-label="주비 홈"><JoobiLockup variant="header" /></Link>
          <nav aria-label="주요 화면" className={styles.headerNav}>
            <Link href="/calendar" prefetch={false} className={styles.navLink}>주식 일정</Link>
            <Link href="/words" prefetch={false} className={styles.navLink}>용어 사전</Link>
            <Link href="/calculators" prefetch={false} className={styles.navLink}>계산기</Link>
            <Link href="/about" prefetch={false} className={styles.navLink}>주비 소개</Link>
            <Link href="/?view=insights" prefetch={false} className={styles.headerAction}>주비 열기 <ArrowRight size={16} aria-hidden="true" /></Link>
          </nav>
        </div>
      </header>
      <main id="content" className={wide ? undefined : styles.container}>
        {!wide && <nav aria-label="현재 위치" className={styles.crumbs}>
          <ol>
            {crumbs.map((crumb, index) => (
              <li key={crumb.path}>
                {index === crumbs.length - 1
                  ? <span aria-current="page">{crumb.name}</span>
                  : <Link href={crumb.path} prefetch={false}>{crumb.name}</Link>}
              </li>
            ))}
          </ol>
        </nav>}
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

import Link from 'next/link';
import JoobiLockup from '@/components/brand/JoobiLockup';
import { SITE_LINKS } from '@/config/siteLinks';
import styles from './PublicPage.module.css';

export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.container}>
        <div className={styles.footerTop}>
          <div className={styles.footerBrand}><JoobiLockup variant="header" /><p>내 주식을 이해하는 개인 주식비서</p></div>
          {SITE_LINKS.map(group => (
            <nav key={group.title} aria-label={group.title} className={styles.footerGroup}>
              <h2>{group.title}</h2>
              <ul>{group.links.map(link => <li key={link.href}><Link href={link.href} prefetch={false}>{link.label}</Link></li>)}</ul>
            </nav>
          ))}
        </div>
        <p className={styles.footerNote}>주비는 투자 정보를 이해하도록 돕는 서비스예요. 특정 종목을 사거나 팔라고 권하지 않아요. 정보의 기준 시점과 출처를 확인하고, 투자 판단은 신중하게 해주세요.</p>
      </div>
    </footer>
  );
}

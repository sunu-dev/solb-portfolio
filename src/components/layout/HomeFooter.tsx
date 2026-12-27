import { HOME_LINKS } from '@/config/siteLinks';
import styles from './HomeFooter.module.css';

/** 홈 맨 아래. 서버가 보내는 첫 화면(StartupShell)과 준비가 끝난 홈이 함께 쓴다. 검색 엔진은 이 링크로 공개 화면을 찾는다. */
export default function HomeFooter() {
  return (
    <footer className={styles.footer}>
      <nav aria-label="주비 안내">
        <ul>{HOME_LINKS.map(link => <li key={link.href}><a href={link.href}>{link.label}</a></li>)}</ul>
      </nav>
      <p>© 2026 Joobi · made by sunulab</p>
    </footer>
  );
}

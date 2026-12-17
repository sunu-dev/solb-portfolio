import type { ReactNode } from 'react';
import Link from 'next/link';
import ui from '@/components/ui/AppUI.module.css';
import styles from './AdminDoor.module.css';

/**
 * 관리자 화면에 들어가기 전 단계(로그인·확인 중·권한 없음·서버 지연·2단계 인증)의 공통 틀.
 * 2026-12-17 사용자 선택 B안 "운영실 문": 로그인 뒤 관리자 화면(짙은 사이드바)과 이어지게
 * PC에서는 왼쪽 짙은 판에, 휴대폰에서는 위쪽 짙은 띠에 들어가면 볼 4묶음 메뉴 이름만 보여 준다(숫자 없음).
 * 시안: https://claude.ai/artifact/KhBAWzHgNfCbRRFsHLdgMJ
 */
const ROOMS = [
  { name: '오늘', detail: '가입·방문·AI 질문, 확인할 일' },
  { name: '이용자', detail: '이용 현황, 의견·신고, 가입 대기' },
  { name: 'AI', detail: '답변 개선, AI 감사, 이번 달 비용' },
  { name: '운영', detail: '신규 상장, 서비스 설정' },
] as const;

function BrandMark() {
  return <svg className={styles.markIcon} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <path d="M7 31 L15 20 L22 24 L33 10" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="33" cy="10" r="3.2" fill="currentColor" />
  </svg>;
}

export function AdminDoorTrust() {
  return <p className={styles.trust}>
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" strokeWidth="1.5" d="M4 7V5a4 4 0 0 1 8 0v2M3 7h10v7H3z" /></svg>
    관리자 접속은 모두 기록돼요 · 2년 보관
  </p>;
}

export function AdminDoorHomeLink() {
  return <Link className={styles.homeLink} href="/">주비 홈으로</Link>;
}

export default function AdminDoor({ title, children, live = true }: { title: string; children?: ReactNode; live?: boolean }) {
  return <main className={styles.door}>
    <aside className={styles.panel} aria-label="주비 운영실 안내">
      <p className={styles.brand}><span className={styles.mark}><BrandMark /></span>주비 운영실</p>
      <ul className={styles.rooms}>
        {ROOMS.map(room => <li key={room.name}><b>{room.name}</b><span>{room.detail}</span></li>)}
      </ul>
    </aside>
    <section className={styles.body} aria-labelledby="admin-door-title" aria-live={live ? 'polite' : undefined}>
      <div className={styles.inner}>
        <h1 id="admin-door-title" className={ui.pageTitle}>{title}</h1>
        {children}
      </div>
    </section>
  </main>;
}

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import appUI from '@/components/ui/AppUI.module.css';
import { NOTICES } from '@/config/notices';
import { SITE_IMAGE, publicMetadata } from '@/lib/publicMetadata';

export const metadata = publicMetadata({
  title: '공지사항', description: '주비의 약관·방침 변경과 이용 방식 변경을 알려드려요.', path: '/notices', image: SITE_IMAGE,
});

const DAY = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' });
const dayLabel = (date: string) => DAY.format(new Date(`${date}T12:00:00+09:00`));

/** 공지사항 — 원본은 src/config/notices.ts (2026-12-06). */
export default function NoticesPage() {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg, #fff)' }}>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '20px 20px 80px' }}>
        <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', textDecoration: 'none', fontSize: 14, fontWeight: 600, marginBottom: 24 }}>
          <ArrowLeft size={18} aria-hidden="true" />
          돌아가기
        </Link>
        <h1 className={appUI.pageTitle} style={{ margin: '0 0 8px' }}>공지사항</h1>
        <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--text-secondary)', margin: '0 0 28px' }}>
          약관·방침이 바뀌거나 이용 방식이 달라지면 여기에 먼저 알려드려요.
        </p>

        <ol style={{ listStyle: 'none', margin: 0, padding: 0, borderTop: '1px solid var(--border-light)' }}>
          {NOTICES.map(notice => (
            <li key={notice.id} id={notice.id} style={{ padding: '22px 0', borderBottom: '1px solid var(--border-light)', scrollMarginTop: 24 }}>
              <time dateTime={notice.date} style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6 }}>
                {dayLabel(notice.date)}
              </time>
              <h2 style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.5, color: 'var(--text-primary)', margin: '0 0 10px', wordBreak: 'keep-all' }}>
                {notice.title}
              </h2>
              {notice.body.map(paragraph => (
                <p key={paragraph} style={{ fontSize: 15, lineHeight: 1.8, color: 'var(--text-body)', margin: '0 0 8px', wordBreak: 'keep-all' }}>
                  {paragraph}
                </p>
              ))}
              {notice.links?.length ? (
                <p style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', margin: '10px 0 0', fontSize: 14 }}>
                  {notice.links.map(link => (
                    <Link key={link.href} href={link.href} style={{ color: 'var(--text-primary)', fontWeight: 600, textDecoration: 'underline', textUnderlineOffset: 3 }}>
                      {link.label}
                    </Link>
                  ))}
                </p>
              ) : null}
            </li>
          ))}
        </ol>

        <p style={{ fontSize: 13, lineHeight: 1.7, color: 'var(--text-secondary)', marginTop: 24 }}>
          궁금한 점은 <a href="mailto:contact@sunulab.dev" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>contact@sunulab.dev</a>로 보내주세요.
        </p>
      </div>
    </div>
  );
}

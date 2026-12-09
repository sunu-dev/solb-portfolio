import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import { notFound } from 'next/navigation';

// The handwritten Single Day wordmark appears only on these preview screens. Loading it in the root layout
// preloaded 177KB on every joobi.kr page (2026-12-09).
const joobiWordmark = localFont({
  src: '../../../public/fonts/brand/joobi-single-day-regular.ttf',
  weight: '400',
  variable: '--font-wordmark',
  display: 'swap',
  fallback: ['Pretendard', 'sans-serif'],
  adjustFontFallback: false,
});

/**
 * Internal design workbench: opens in local development only, 404 on joobi.kr
 * (2026-12-08 decision — it was reachable by anyone who knew the address).
 */
export default function InternalPreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === 'production') notFound();
  return <div className={joobiWordmark.variable} style={{ display: 'contents' }}>{children}</div>;
}

import type { Metadata } from 'next';
import Script from 'next/script';
import { HOME_SNAPSHOT_ID, HOME_SNAPSHOT_SCRIPT } from '@/lib/homeSnapshot';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
// Pretendard ships inside the app CSS so first paint no longer waits on a second origin (2026-12-09).
import '@/fonts/pretendard/pretendard-dynamic-subset.css';
import './globals.css';
import localFont from 'next/font/local';
import { cn } from "@/lib/utils";

// Page titles: a subset of Sunflower Bold holding only title glyphs (scripts/subset-title-font.mjs).
const joobiTitle = localFont({
  src: '../../public/fonts/brand/joobi-title-sunflower-bold.woff',
  weight: '700',
  variable: '--font-title-face',
  display: 'swap',
  fallback: ['Pretendard Variable', 'Pretendard', 'sans-serif'],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  metadataBase: new URL('https://joobi.kr'),
  title: '주비 | 내 주식 비서',
  icons: { icon: [{ url: '/joobi-icon.svg?v=20260908', type: 'image/svg+xml' }], shortcut: '/favicon.ico?v=20260908' },
  description: '내 주식의 변화와 시장 소식, 낯선 용어를 연결해 이해하도록 돕는 개인 주식비서.',
  openGraph: {
    title: '주비 — 오늘 내 주식을 챙기는 개인 주식비서',
    description: '내 자산과 종목 변화, 시장 흐름, 챙길 일을 한곳에서 확인해요.',
    type: 'website',
    locale: 'ko_KR',
    siteName: '주비',
  },
  twitter: {
    card: 'summary_large_image',
    title: '주비 — 오늘 내 주식을 챙기는 개인 주식비서',
    description: '내 자산과 종목 변화, 시장 흐름, 챙길 일을 한곳에서 확인해요.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" suppressHydrationWarning className={cn("h-full antialiased", "font-sans", joobiTitle.variable)} style={{ colorScheme: 'light' }}>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        {/* 재방문 홈 사본은 같은 배포에서만 쓴다(src/lib/homeSnapshot.ts). */}
        <meta name="joobi-build" content={process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? 'local'} />
        <link rel="manifest" href="/manifest.json" />
        <meta name="color-scheme" content="light" />
        <meta name="theme-color" content="#FFFFFF" />
        {/* iOS PWA */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="주비" />
        {/* iOS 홈 화면·링크 미리보기 기본 경로(/apple-touch-icon.png). 모서리는 iOS가 둥글리므로 바탕이 꽉 찬 그림. */}
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=20261212" />
        <link rel="apple-touch-icon" sizes="512x512" href="/icon-512.png?v=20260908" />
      </head>
      <body className="min-h-full bg-[#F2F4F6]">
        {/* Apply the theme before first paint so a phone in dark mode does not flash white.
            Same rule as useDarkMode: the saved button choice wins, otherwise the system setting. */}
        <Script id="theme-init" strategy="beforeInteractive">{`
          try {
            var saved = JSON.parse(localStorage.getItem('solb-portfolio-storage') || '{}').state || {};
            var chosen = saved.darkModeChosen != null ? saved.darkModeChosen : saved.darkMode === true;
            var dark = chosen ? saved.darkMode === true : window.matchMedia('(prefers-color-scheme: dark)').matches;
            if (dark) document.documentElement.classList.add('dark');
          } catch (e) {}
          // 로그인 기록(Supabase 세션)이 있거나 로그인에서 막 돌아온 경우에만 기존 로딩 화면을, 아니면 홈 뼈대를 먼저 보인다(StartupShell).
          try {
            var member = /[?&#](code|access_token)=/.test(location.search + location.hash);
            for (var i = 0; !member && i < localStorage.length; i++) member = /^sb-.+-auth-token$/.test(localStorage.key(i) || '');
            if (member) document.documentElement.setAttribute('data-auth-hint', 'member');
          } catch (e) {}
        `}</Script>
        {/* 비로그인 재방문: 지난 홈 사본을 첫 그림에 그린다(실제 홈이 그려지면 HomeContent가 지운다). */}
        <div id={HOME_SNAPSHOT_ID} hidden aria-hidden="true" inert suppressHydrationWarning dangerouslySetInnerHTML={{ __html: '' }} />
        <script id="home-snapshot" dangerouslySetInnerHTML={{ __html: HOME_SNAPSHOT_SCRIPT }} />
        {children}
        <Analytics />
        <SpeedInsights />
        {/* Kakao SDK loads only where a 카카오톡 share button appears (src/lib/kakaoSdk.ts). */}
        {process.env.NODE_ENV === 'production' ? (
          <Script id="sw-register" strategy="afterInteractive">{`
            if ('serviceWorker' in navigator) {
              window.addEventListener('load', function() {
                navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(function(err) {
                  console.warn('SW registration failed:', err);
                });
              });
            }
          `}</Script>
        ) : (
          <Script id="sw-dev-cleanup" strategy="beforeInteractive">{`
            if ('serviceWorker' in navigator) {
              navigator.serviceWorker.getRegistrations().then(function(registrations) {
                return Promise.all(registrations.map(function(registration) { return registration.unregister(); }));
              }).then(function() {
                if ('caches' in window) {
                  return caches.keys().then(function(keys) {
                    return Promise.all(keys.map(function(key) { return caches.delete(key); }));
                  });
                }
              }).catch(function() {});
            }
          `}</Script>
        )}
      </body>
    </html>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { useUsageTelemetry } from '@/hooks/useUsageTelemetry';
import { usageEvent } from '@/lib/usageTelemetry';

/**
 * 소개 화면 이용 기록(2026-12-22) — 앱 화면과 같은 무작위 브라우저 번호·방문 번호로 머문 시간과 단계만 남긴다.
 * 로그인 기록이 있는 브라우저(data-auth-hint="member")는 회원이라 세지 않는다. 종목·주소·글은 싣지 않는다.
 */
export default function AboutTelemetry() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setEnabled(document.documentElement.dataset.authHint !== 'member'));
    return () => cancelAnimationFrame(frame);
  }, []);
  useUsageTelemetry({ enabled, userId: null, feature: 'about', guestOnly: true });
  // 링크마다 처리기를 달지 않고 한곳에서 본다: 가입 → about_signup, 주비 질문 → about_ask, 그 밖에 앱으로 가는 링크 → about_app.
  useEffect(() => {
    if (!enabled) return;
    const click = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href]');
      const href = link?.getAttribute('href') ?? '';
      if (!href.startsWith('/') || href.startsWith('//')) return;
      if (/[?&]signup=1/.test(href)) usageEvent('about_signup');
      else if (/[?&]ask=/.test(href)) usageEvent('about_ask');
      else if (href === '/' || href.startsWith('/?')) usageEvent('about_app');
    };
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, [enabled]);
  return null;
}

import type { ReactNode } from 'react';
import { SITE_IMAGE, publicMetadata } from '@/lib/publicMetadata';

// The help page is a client component, so its document title lives here (2026-12-09: /help showed the home title).
export const metadata = publicMetadata({
  title: '이용 도움말',
  description: '주비 사용법과 자주 묻는 질문, 공지사항과 오류·개선 요청을 한곳에서 볼 수 있어요.',
  path: '/help', image: SITE_IMAGE,
});

export default function HelpLayout({ children }: { children: ReactNode }) {
  return children;
}

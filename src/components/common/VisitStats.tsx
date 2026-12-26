'use client';
import { Analytics, type BeforeSend } from '@vercel/analytics/next';
import { visitsOff } from '@/lib/visitsOff';

/** Vercel 방문 통계에서도 /visit-off를 연 브라우저를 뺀다. null을 돌려주면 그 방문은 보내지 않는다. */
export const countedOnly: BeforeSend = event => (visitsOff() ? null : event);

export default function VisitStats() {
  return <Analytics beforeSend={countedOnly} />;
}

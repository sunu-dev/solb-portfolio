import type { Metadata } from 'next';
import VisitOff from './VisitOff';

export const metadata: Metadata = {
  title: '방문 수에서 빼기 | 주비',
  robots: { index: false, follow: false },
};

export default function VisitOffPage() {
  return <VisitOff />;
}

import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';

/**
 * Internal design workbench: opens in local development only, 404 on joobi.kr
 * (2026-12-08 decision — it was reachable by anyone who knew the address).
 */
export default function InternalPreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === 'production') notFound();
  return children;
}

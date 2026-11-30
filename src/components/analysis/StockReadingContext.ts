'use client';

import { createContext } from 'react';
import type { ReadingPage, ReadingRef } from '@/lib/stockReadingGraph';

export const StockReadingContext = createContext<{
  root: ReadingPage;
  href: (target: ReadingRef) => string;
  open: (target: ReadingRef, trigger: HTMLElement) => void;
} | null>(null);

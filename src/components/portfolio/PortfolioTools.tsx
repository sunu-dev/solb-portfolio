'use client';

import DictionaryShortcut from '@/components/learning/DictionaryShortcut';
import styles from './PortfolioTools.module.css';

/** The dictionary at the right end of the heading row. Joobi stays at the bottom right on every screen (2026-12-07). */
export default function PortfolioTools() {
  return <div className={styles.tools} data-learning-desk aria-label="내 투자 도구">
    <DictionaryShortcut size={40} />
  </div>;
}

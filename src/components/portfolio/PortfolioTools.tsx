'use client';

import DictionaryShortcut from '@/components/learning/DictionaryShortcut';
import JoobiAssistantLauncher from '@/components/learning/JoobiAssistantLauncher';
import styles from './PortfolioTools.module.css';

/** Joobi and the dictionary as one pair at the right end of the heading row; dialogs keep the page in place. */
export default function PortfolioTools() {
  return <div className={styles.tools} data-learning-desk aria-label="내 투자 도구">
    <JoobiAssistantLauncher iconOnly />
    <DictionaryShortcut size={40} />
  </div>;
}

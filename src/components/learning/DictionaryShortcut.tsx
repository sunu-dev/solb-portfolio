'use client';

import Image from 'next/image';
import { openStockDictionary } from '@/lib/dictionaryNavigation';
import styles from './DictionaryShortcut.module.css';

export default function DictionaryShortcut({ size = 34 }: { size?: number }) {
  return <button type="button" className={styles.shortcut} aria-label="내 주식사전" title="주식사전" aria-haspopup="dialog" onClick={() => openStockDictionary()}>
    <Image className={styles.icon} src="/illustrations/joobi/dictionary-brown-v1.png" alt="" width={size} height={Math.round(size * 31 / 34)} sizes={`${size}px`} style={{ width: size }} aria-hidden="true" />
  </button>;
}

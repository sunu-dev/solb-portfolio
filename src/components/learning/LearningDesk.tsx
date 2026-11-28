'use client';
import { useId, useRef, useState } from 'react';
import DeferredJoobiChat from './DeferredJoobiChat';
import DictionaryShortcut from './DictionaryShortcut';
import { usePersonalDictionary } from './PersonalLearningProvider';
import JoobiAvatar from './JoobiAvatar';
import styles from './LearningDesk.module.css';
import chat from './JoobiChat.module.css';
export default function LearningDesk({ symbol }: { symbol?: string }) {
  const [view, setView] = useState<'ask' | null>(null);
  const { owner } = usePersonalDictionary();
  const id = useId();
  const trigger = useRef<HTMLButtonElement | null>(null);
  return <section className={styles.desk} data-learning-desk aria-label="주비에게 질문하고 용어 모으기">
    <div className={styles.navigation}><button type="button" aria-label="주비에게 물어보기" aria-expanded={view === 'ask'} aria-controls={id} onClick={event => { trigger.current = event.currentTarget; setView('ask'); }}><JoobiAvatar size={28} /><span className={styles.navigationLabel} aria-hidden="true">주비에게 물어보기</span></button><DictionaryShortcut /></div>
    <div id={id} hidden={!view}>{view && <div className={chat.panel}><DeferredJoobiChat key={`${owner}:${symbol}`} symbol={symbol} onClose={() => { setView(null); requestAnimationFrame(() => trigger.current?.focus()); }} /></div>}</div>
  </section>;
}

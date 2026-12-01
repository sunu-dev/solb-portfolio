'use client';

import { useId } from 'react';
import { useJoobiCharacter } from '@/hooks/useJoobiCharacter';
import JoobiAvatar from './JoobiAvatar';
import JoobiSproutRig from './JoobiSproutRig';
import styles from './JoobiLoadingCharacter.module.css';

/** The existing portrait is articulated at render time; no timers or account requests. */
export default function JoobiLoadingCharacter({ error = false, consent = false }: { error?: boolean; consent?: boolean }) {
  const character = useJoobiCharacter();
  const id = useId().replace(/:/g, '');
  if (character !== 'sprout') return <JoobiAvatar size={112} mood={error ? 'retry' : consent ? 'privacy' : 'checking'} />;
  return <span className={styles.character} data-state={error ? 'error' : 'pending'} data-mood={error ? 'retry' : consent ? 'privacy' : 'checking'} aria-hidden="true">
    <svg viewBox="0 0 1254 1254" focusable="false">
      <ellipse className={styles.shadow} cx="635" cy="1130" rx="235" ry="24" />
      <JoobiSproutRig id={id} classes={styles} />
    </svg>
  </span>;
}

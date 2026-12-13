'use client';

import Image from 'next/image';
import { getJoobiCharacter, type JoobiCharacter } from '@/config/joobiCharacters';
import { useJoobiCharacter } from '@/hooks/useJoobiCharacter';
import styles from './JoobiAvatar.module.css';

import { JOOBI_REACTIONS, type JoobiMood } from '@/lib/joobiReactions';

/** Decorative portrait: the adjacent heading or option label supplies the name. */
export function JoobiPortrait({ character, size = 36, mood = 'idle', eager = false }: { character: JoobiCharacter; size?: number; mood?: JoobiMood; eager?: boolean }) {
  const selected = getJoobiCharacter(character);
  return <span className={styles.avatar} data-mood={mood} style={{ width: size, height: size }} aria-hidden="true">
    <Image src={selected.image} alt="" width={size} height={size} sizes={`${size}px`} loading={eager ? 'eager' : undefined} />
    {mood !== 'idle' && <span className={styles.reaction}>{JOOBI_REACTIONS[mood]}</span>}
  </span>;
}

/** eager: 처음부터 보이는 버튼(예: 떠 있는 주비 버튼)은 그림을 바로 받는다. 늦게 받으면 아이폰에서 빈 흰 원으로 보인다. */
export default function JoobiAvatar({ large = false, size, mood = 'idle', eager = false }: { large?: boolean; size?: number; mood?: JoobiMood; eager?: boolean }) {
  const character = useJoobiCharacter();
  return <JoobiPortrait character={character} size={size ?? (large ? 56 : 36)} mood={mood} eager={eager} />;
}

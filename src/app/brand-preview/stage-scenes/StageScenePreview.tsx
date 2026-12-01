'use client';
import { useState, type CSSProperties } from 'react';
import JoobiStageScene from '@/components/learning/JoobiStageScene';
import { JOOBI_STAGES, type JoobiStage } from '@/lib/joobiProgress';
import type { JoobiCharacter } from '@/config/joobiCharacters';
import chat from '@/components/learning/JoobiChat.module.css';
import styles from './preview.module.css';

const STAGES = Object.keys(JOOBI_STAGES) as JoobiStage[];

/** Development-only check of every real chat stage, at chat size and enlarged. */
export default function StageScenePreview() {
  const [dark, setDark] = useState(false);
  const [character, setCharacter] = useState<JoobiCharacter>('sprout');
  const [still, setStill] = useState(false);
  const [seconds, setSeconds] = useState(0);
  return <div className={`${styles.preview} ${dark ? 'dark' : ''}`} data-still={still} style={{ '--pose-time': `-${seconds}s` } as CSSProperties}>
    <nav className={styles.toolbar} aria-label="검수 화면">
      <button type="button" aria-pressed={character === 'sprout'} onClick={() => setCharacter('sprout')}>새싹</button>
      <button type="button" aria-pressed={character === 'dog'} onClick={() => setCharacter('dog')}>강아지</button>
      <button type="button" aria-pressed={dark} onClick={() => setDark(!dark)}>어두운 화면</button>
      <button type="button" aria-pressed={still} onClick={() => setStill(!still)}>프레임 확인</button>
      {still && <label>동작 시점 <input type="range" min="0" max="4.8" step=".1" value={seconds} onChange={e => setSeconds(Number(e.target.value))} />{seconds}초</label>}
    </nav>
    <section className={styles.chatColumn} aria-label="채팅 크기">
      {STAGES.map(stage => <div key={stage} className={chat.waiting} role="status" data-testid={`row-${stage}`}>
        <JoobiStageScene stage={stage} character={character} /><span>{JOOBI_STAGES[stage]}</span>
        <span className={chat.dots} aria-hidden="true"><i /><i /><i /></span>
      </div>)}
    </section>
    <section className={styles.grid} aria-label="확대">
      {STAGES.map(stage => <figure key={stage} data-testid={`large-${stage}`}>
        <JoobiStageScene stage={stage} character={character} size={168} />
        <figcaption>{JOOBI_STAGES[stage]}</figcaption>
      </figure>)}
    </section>
  </div>;
}

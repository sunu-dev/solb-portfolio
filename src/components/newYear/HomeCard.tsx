'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useEconomicEvents } from '@/hooks/useEconomicEvents';
import { useNewYearPage } from '@/hooks/useNewYearPage';
import type { Piece } from '@/lib/newYear/cake';
import { NEW_YEAR_PATH, NEW_YEAR_TITLE, startLine } from '@/lib/newYear/copy';
import { circledLine } from '@/lib/newYear/days';
import { newYearDays } from '@/lib/newYear/daysData';
import { homeCard, nextStep, updateNewYearPage, type NewYearPage } from '@/lib/newYear/store';
import { kstDate } from '@/utils/kstDate';
import art from './art.module.css';
import { CakeThumb, MiniCake } from './CakeArt';
import styles from './home.module.css';

const StartFace = ({ line, pieces }: { line: string; pieces: readonly Piece[] }) => <>
  <span className={styles.words}><strong>{NEW_YEAR_TITLE}</strong><span>{line}</span></span>
  <CakeThumb pieces={pieces} className={styles.short} />
  <CakeThumb pieces={pieces} width={420} className={styles.long} />
</>;

/** 홈이 준비되는 동안의 자리(StartupShell). 아래의 시작 카드와 높이가 같아야 검색창이 밀리지 않는다. */
export const NewYearCardPlace = () => <div className={`${art.paper} ${styles.start} ${styles.place}`}><StartFace line={startLine(null, false)} pieces={[]} /></div>;

function CircledDay({ page, now }: { page: NewYearPage; now: number }) {
  const { data, error } = useEconomicEvents(), today = kstDate(now).key;
  const events = data || error ? newYearDays(data?.events ?? []).filter(day => day.date === today) : null;
  return <Link href={NEW_YEAR_PATH} prefetch={false} className={`${art.paper} ${styles.day}`}>
    <strong>오늘은 동그라미 친 날이에요</strong>
    {/* 오늘 일정을 받기 전에는 줄만 비워 둔다. 다른 말이 먼저 나왔다가 바뀌지 않게 한다. */}
    <span className={styles.today}>{events ? circledLine(events, now) : '\u00a0'}</span>
    <span className={styles.board}><span>{page.pieces.length ? '새해에 썬 떡' : NEW_YEAR_TITLE}</span><MiniCake pieces={page.pieces} /></span>
  </Link>;
}

/**
 * 홈의 새해 카드. pieces는 보유 종목의 금액으로 썬 떡이다. 카드를 누르면 이 떡이 이미 썰린 채로 열린다.
 * 계좌의 몫은 주소에 넣지 않고 이 브라우저 안에서만 건넨다.
 */
export default function NewYearHomeCard({ now, pieces = [] }: { now: number; pieces?: readonly Piece[] }) {
  // 홈의 공유 시계(useNow)는 첫 그림에서 0일 수 있다. 카드가 한 박자 늦게 생겨 아래가 밀리지 않게, 그때는 지금 시각을 쓴다.
  const page = useNewYearPage(), [opened] = useState(() => Date.now()), at = now || opened, card = homeCard(page, at);
  if (card === 'day') return <CircledDay page={page} now={at} />;
  if (card !== 'start') return null;
  return <Link href={NEW_YEAR_PATH} prefetch={false} className={`${art.paper} ${styles.start}`}
    onClick={() => updateNewYearPage(old => old.pieces.length || !pieces.length ? old : { ...old, pieces: [...pieces] })}>
    <StartFace line={startLine(nextStep(page), pieces.length > 0)} pieces={page.pieces.length ? page.pieces : pieces} />
  </Link>;
}

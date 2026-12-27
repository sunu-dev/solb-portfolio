'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useNow } from '@/hooks/useNow';
import { countdown, hasCome, nextIndex, type Occurrence } from '@/lib/nextOccurrence';
import { kstDate, longDay, shortDay } from '@/utils/kstDate';
import styles from './Calendar.module.css';

/**
 * 지금 시각에 따라 달라지는 조각만 모았다. 서버가 만든 화면은 며칠 전 것일 수 있어 '다음 일정'을 브라우저에서 다시 고른다.
 * 남은 날은 서버 HTML에 넣지 않는다(검색 결과에 지난 숫자가 남는다).
 */
export interface LiveItem { at: string; timeKnown: boolean; time: string; note?: string }

export function CalendarSheet({ top, main, bottom, small = false }: { top: string; main: string; bottom: string; small?: boolean }) {
  return (
    <span className={`${styles.sheet} ${small ? styles.sheetSmall : ''}`} aria-hidden="true">
      <span className={styles.sheetTop}>{top}</span>
      <span className={styles.sheetMain}>{main}</span>
      <span className={styles.sheetBottom}>{bottom}</span>
    </span>
  );
}

const sheetOf = (at: string) => { const day = kstDate(at); return { top: `${day.month}월`, main: String(day.day), bottom: `${day.weekday}요일` }; };

function useNext(items: readonly LiveItem[], initial: number) {
  const now = useNow();
  return { now, item: items[now ? nextIndex(items, now) : initial] };
}

/** 화면 맨 위의 답: 다음 발표가 언제인지. */
export function NextRelease({ items, initial, label, done }: { items: LiveItem[]; initial: number; label: string; done: string }) {
  const { now, item } = useNext(items, initial);
  if (!item) return <p className={styles.nextDone}>{done}</p>;
  return (
    <div className={styles.next}>
      <CalendarSheet {...sheetOf(item.at)} />
      <div className={styles.nextText}>
        <p className={styles.nextLabel}>{label}{now > 0 && <span className={styles.countdown}>{countdown(item.at, now)}</span>}</p>
        <p className={styles.nextWhen}><strong>{longDay(kstDate(item.at))}</strong> {item.time && <span>{item.time}</span>}</p>
        {item.note && <p className={styles.nextNote}>{item.note}</p>}
      </div>
    </div>
  );
}

/** 가장 가까운 일정 다음에 이어지는 세 가지. */
export function Upcoming({ items, initial }: { items: (LiveItem & { href: string })[]; initial: number }) {
  const now = useNow(), first = now ? nextIndex(items, now) : initial;
  const rest = first < 0 ? [] : items.slice(first + 1, first + 4);
  if (!rest.length) return null;
  return (
    <div className={styles.upcoming}>
      <h2>이어지는 일정</h2>
      <ul>
        {rest.map(item => (
          <li key={`${item.at}${item.note}`}><Link href={item.href} prefetch={false}><span>{shortDay(kstDate(item.at))}</span> {item.note}</Link></li>
        ))}
      </ul>
    </div>
  );
}

/** 표에서 다음 차례인 줄에 붙는 표시. */
export function NextMark({ items, index, initial }: { items: { at: string; timeKnown: boolean }[]; index: number; initial: number }) {
  const now = useNow();
  return (now ? nextIndex(items, now) : initial) === index ? <span className={styles.nextMark}>다음</span> : null;
}

/** 결과가 아직 없는 칸. 받은 화면이 발표 전에 만든 것이어도, 시각이 지났으면 '발표 전'이라고 하지 않는다. */
export function AwaitingResult({ item, come, href }: { item: Occurrence; come: boolean; href: string }) {
  const now = useNow();
  return (now ? hasCome(item, now) : come) ? <a href={href} target="_blank" rel="noopener noreferrer">원문 보기</a> : <>발표 전</>;
}

const REFRESH_FIRST_MS = 5000, REFRESH_EVERY_MS = 5 * 60000, REFRESH_TIMES = 6;
/**
 * 발표가 난 지 하루 안인데 결과가 없는 화면을 받았으면 스스로 다시 읽는다. 결과가 들어오면 멈춘다. `unanswered`는 결과가 없는 발표의 시각.
 * 오랜만에 온 사람에게는 먼저 지난 화면이 나가고, 그 방문이 새 화면을 만들게 한다(ISR). 그래서 5초 뒤에 한 번, 그다음은 5분마다 본다.
 */
export function RefreshAfterRelease({ unanswered }: { unanswered: string[] }) {
  const now = useNow(), router = useRouter();
  const waiting = now > 0 && unanswered.some(at => { const since = now - Date.parse(at); return since >= 0 && since < 86400000; });
  useEffect(() => {
    if (!waiting) return;
    let left = REFRESH_TIMES;
    const ask = () => { router.refresh(); if (--left) timer = setTimeout(ask, REFRESH_EVERY_MS); };
    let timer = setTimeout(ask, REFRESH_FIRST_MS);
    return () => clearTimeout(timer);
  }, [waiting, router]);
  return null;
}

type SheetFace = { top: string; main: string; bottom: string };
/** 일정 목록 화면의 카드. 달력 한 장에 다음 날짜가 적힌다. 날짜가 없는 주제(거래시간)는 `face`를 쓴다. */
export function TopicCard({ href, name, blurb, items = [], initial = -1, face }: { href: string; name: string; blurb: string; items?: LiveItem[]; initial?: number; face?: SheetFace }) {
  const { item } = useNext(items, initial);
  return (
    <Link href={href} prefetch={false} className={styles.topic}>
      <CalendarSheet small {...face ?? (item ? sheetOf(item.at) : { top: '일정', main: '–', bottom: '확인 중' })} />
      <span className={styles.topicText}>
        <strong>{name}</strong>
        <span>{blurb}</span>
        {item && <span className={styles.topicWhen}><span className="sr-only">다음은 {longDay(kstDate(item.at))} </span>{item.time}</span>}
      </span>
    </Link>
  );
}

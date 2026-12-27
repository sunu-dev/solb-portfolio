'use client';

import { US_SESSIONS, US_SHIFT, usBoard, usSessionTime } from '@/config/usTradingHours';
import { usCalendarDay } from '@/config/usTradingCalendar';
import { useNow } from '@/hooks/useNow';
import { easternToKstMinutes, getMarketStatus } from '@/utils/marketStatus';
import { clock, kstDate } from '@/utils/kstDate';
import styles from './Calendar.module.css';

const SENTENCE: Record<string, string> = {
  '정규장 진행': '지금 정규장이 열려 있어요.', '개장 전': '아직 정규장이 열리기 전이에요.',
  '정규장 마감': '지금은 정규장이 닫혀 있어요.', 휴장: '지금은 쉬는 날이에요.',
};

/**
 * 지금이 거래일에 드는지. 미국은 한국 아침(주간거래가 열리는 때)에 새 거래일이 시작한다.
 * 한국의 월요일 낮은 미국 날짜로 일요일 밤이지만 쉬는 날이 아니다.
 */
function onTradingDay(market: 'KR' | 'US', now: number): boolean {
  if (market === 'KR') return getMarketStatus(new Date(now)).kr.labelSimple !== '휴장';
  const day = kstDate(now - (US_SESSIONS[0].from + easternToKstMinutes(new Date(now))) * 60000);
  return !['토', '일'].includes(day.weekday) && !usCalendarDay(day.key).holiday;
}

/** 지금 열려 있는지와 다음에 일어날 일. 서버 HTML에는 넣지 않는다(지난 상태가 남는다). */
export function MarketNow({ market }: { market: 'KR' | 'US' }) {
  const now = useNow();
  const status = now ? getMarketStatus(new Date(now))[market === 'KR' ? 'kr' : 'us'] : null;
  const sentence = status && SENTENCE[status.labelSimple === '휴장' && onTradingDay(market, now) ? '개장 전' : status.labelSimple];
  // 자리를 미리 잡아 두어 글이 들어올 때 아래가 밀리지 않게 한다.
  return <p className={styles.marketNow}>{sentence ? <><strong>{sentence}</strong> {status.nextEvent.replace(' · 한국 시간', '')}</> : null}</p>;
}

export interface BoardRow { label: string; time: string; note: string; from: number; to: number; main?: boolean }

/** 하루 시간표. 줄마다 그 시간이 하루의 어디인지 막대로 보인다. 시각은 글로도 적혀 있어 그림은 읽지 않아도 된다. */
export function SessionBoard({ rows, from, to, ticks, market }: { rows: BoardRow[]; from: number; to: number; ticks: [number, string][]; market: 'KR' | 'US' }) {
  const now = useNow(), at = now ? kstDate(now) : null;
  const place = (minutes: number) => (minutes - from) / (to - from) * 100;
  const minutes = at ? at.hour * 60 + at.minute + (at.hour * 60 + at.minute < from && to > 1440 ? 1440 : 0) : null;
  const line = minutes !== null && onTradingDay(market, now) && minutes >= from && minutes <= to ? place(minutes) : null;
  return (
    <div className={styles.board}>
      <div className={styles.boardAxis} aria-hidden="true">
        {ticks.map(([tick, name]) => <span key={tick} style={{ left: `${place(tick)}%` }} data-edge={tick === from ? 'start' : tick === to ? 'end' : undefined}>{name}</span>)}
        {line !== null && at && <span className={styles.boardNow} style={{ left: `${Math.max(8, Math.min(92, line))}%` }}>지금 {clock(at)}</span>}
      </div>
      <ul>
        {rows.map(row => (
          <li key={row.label}>
            <div className={styles.boardText}><strong>{row.label}</strong><span>{row.time}</span><p>{row.note}</p></div>
            <div className={styles.track} aria-hidden="true">
              <span className={styles.trackFill} data-main={row.main || undefined} style={{ left: `${place(row.from)}%`, width: `${place(row.to) - place(row.from)}%` }} />
              {line !== null && <span className={styles.trackNow} style={{ left: `${line}%` }} />}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 서머타임이 바뀐 직후에는 서버가 만든 화면이 묵어 있을 수 있어, 어느 시간을 쓰는지 브라우저가 다시 고른다. */
function useShift(initial: number) {
  const now = useNow();
  return now ? easternToKstMinutes(new Date(now)) : initial;
}

/** 미국 거래시간 화면의 답: 지금 쓰는 정규장 시각. */
export function UsRegularHours({ initial }: { initial: number }) {
  const shift = useShift(initial);
  return (
    <>
      <p className={styles.nextLabel}>지금 정규장 시간 <span className={styles.countdown}>{shift === US_SHIFT.summer ? '서머타임' : '겨울 시간'}</span></p>
      <p className={styles.bigTime}>{usSessionTime(US_SESSIONS[2], shift)}</p>
    </>
  );
}

export function UsSessionBoard({ initial }: { initial: number }) {
  return <SessionBoard market="US" {...usBoard(useShift(initial))} />;
}

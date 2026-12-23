'use client';

import type { RefObject } from 'react';
import { useEconomicEvents } from '@/hooks/useEconomicEvents';
import { marketTodayLabel, type MarketTodayItem } from '@/lib/marketToday';
import { pickMarketStory } from '@/lib/starterStocks';
import { koreanDayLabel } from '@/lib/stockGlance';
import styles from './OnboardingStart.module.css';

/** 종목을 고르기 어려운 사람에게: 최근 발표 하나와 그 숫자가 내 주식까지 이어지는 과정. 최근 발표가 없으면 시장 한 줄. */
export default function StarterMarket({ now, lines, headingRef, onStart, onPick }: {
  now: number;
  lines: MarketTodayItem[];
  headingRef: RefObject<HTMLHeadingElement | null>;
  onStart: () => void;
  onPick: () => void;
}) {
  const { data, error, retry } = useEconomicEvents();
  const story = data ? pickMarketStory(data.events, now) : null;
  const waiting = !data && !error;
  const failed = !story && !waiting && !lines.length;
  // 미국 발표는 한국 밤에 나와 다음 날 읽게 된다. 날짜 대신 24시간으로 '오늘 이야기'를 가른다.
  const fresh = !story || now - Date.parse(story.event.at) < 86400000;
  return <>
    <div className={styles.body}>
      <p className={styles.day}>주비가 챙긴 오늘 · {koreanDayLabel(now)}</p>
      <h1 ref={headingRef} tabIndex={-1} className={styles.title}>{failed ? '시장 이야기를 불러오지 못했어요' : fresh ? '오늘은 이 이야기부터 봐요' : '최근에 이 숫자가 나왔어요'}</h1>
      {waiting && <div role="status"><span className="sr-only">시장 이야기를 불러오고 있어요</span><span className={styles.skeleton} /><span className={styles.skeleton} /></div>}
      {story && <>
        <section className={styles.fact}>
          <small>{story.event.title} · {koreanDayLabel(Date.parse(story.event.at))} 발표</small>
          <strong>{story.event.result!.headline}</strong>
          {story.event.result!.previous && <p>이전 발표는 {story.event.result!.previous}였어요.</p>}
          <p><b>{story.term}</b> {story.definition}</p>
        </section>
        <h2 className={styles.stepsTitle}>내 주식까지 어떻게 이어질까요?</h2>
        <p className={styles.muted}>이해를 돕는 예시예요. 실제로 일어난 결과와는 구분해서 봐 주세요.</p>
        <ol className={styles.steps}>{story.steps.map(([title, detail]) => <li key={title}><div><b>{title}</b><span>{detail}</span></div></li>)}</ol>
      </>}
      {!story && !waiting && lines.length > 0 && <section className={styles.fact}>
        {lines.map(item => <p key={item.market}><b>{marketTodayLabel(item)}</b> {item.headline}. {item.summary}</p>)}
        <p><b>지수</b> 여러 회사의 주가를 한 숫자로 모은 거예요. 지수가 올라도 내 종목은 내릴 수 있어요.</p>
      </section>}
      {failed && <><p className={styles.lead}>시작한 뒤 주비 리포트에서도 볼 수 있어요.</p>
        <button type="button" className={styles.retry} onClick={retry}>다시 불러오기</button></>}
    </div>
    <div className={styles.bottom}>
      <button type="button" className={styles.cta} onClick={onStart}>주비 시작하기</button>
      <button type="button" className={styles.quiet} onClick={onPick}><u>종목 골라 보기</u></button>
    </div>
  </>;
}

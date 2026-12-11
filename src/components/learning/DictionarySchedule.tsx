'use client';
import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useNow } from '@/hooks/useNow';
import type { EconomicEvent } from '@/lib/economicEvents';
import { cachedScheduleFeed, dictionaryEventKind, dictionarySchedule, loadScheduleFeed, scheduleDateLabel, scheduleResultLine } from '@/lib/dictionarySchedule';
import styles from './StockDictionary.module.css';

const CALENDAR_SELECTOR = 'dialog[aria-labelledby="economic-calendar-title"]';

/** 경제 일정이 이미 열려 사전 아래에 있으면 사전을 닫아 일정을 앞으로 보이고, 아니면 사전 위에 열어 닫았을 때 읽던 자리로 돌아온다. */
function openCalendarOn(key: string, closeDictionary: () => void) {
  const calendar = document.querySelector<HTMLDialogElement>(CALENDAR_SELECTOR);
  if (calendar?.open) closeDictionary();
  window.dispatchEvent(new CustomEvent('open-economic-calendar', { detail: { key } }));
}

/** 경제 발표 용어의 최근·다음 발표. 일정을 확인하지 못하면 아무것도 그리지 않는다. */
export default function DictionarySchedule({ termId, onCloseDictionary }: { termId: string; onCloseDictionary: () => void }) {
  const kind = dictionaryEventKind(termId);
  const [feed, setFeed] = useState(cachedScheduleFeed);
  const now = useNow();
  useEffect(() => {
    if (!kind || feed) return;
    let live = true;
    void loadScheduleFeed().then(data => { if (live && data) setFeed(data); });
    return () => { live = false; };
  }, [kind, feed]);
  const lines = feed ? dictionarySchedule(termId, feed.events, now) : undefined;
  if (!lines) return null;
  const row = (label: string, event: EconomicEvent) => {
    const result = label === '최근 발표' ? scheduleResultLine(event) : undefined;
    return <li key={event.key}><button type="button" onClick={() => openCalendarOn(event.key, onCloseDictionary)}>
      <span><strong>{label}</strong> · {scheduleDateLabel(event)}{result && <> — {result}</>}<span className="sr-only"> · 경제 일정에서 보기</span></span>
      <ChevronRight size={14} aria-hidden="true" />
    </button></li>;
  };
  return <section className={styles.schedule} aria-label="발표 일정">
    <h4>일정</h4>
    <div>
      <p className={styles.scheduleTitle}>{lines.title}</p>
      <ul>{lines.recent && row('최근 발표', lines.recent)}{lines.next && row('다음 발표', lines.next)}</ul>
      {termId === 'dot-plot' && <p className={styles.scheduleNote}>점도표는 3·6·9·12월 회의 때 함께 공개돼요.</p>}
    </div>
  </section>;
}

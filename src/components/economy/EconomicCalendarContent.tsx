'use client';
/** The calendar's contents (events, explanations, guide links). Loaded the first time the calendar opens:
 *  EventExplanation pulls in the exploration library (~120KB gzip), which the home page does not need up front (2026-12-09).
 *  Layout (2026-12-12): view tabs, then one scrolling row of kind chips, then the week bar, so events start sooner.
 *  Data-check notes sit in a small footnote at the end instead of a disclosure near the top. */

import { useState } from 'react';
import { useEconomicEvents } from '@/hooks/useEconomicEvents';
import { eventState, eventTime, kstDay } from '@/lib/economicEvents';
import { dayLabelKo } from '@/utils/koreanDate';
import { EventExplanation } from './EconomicHighlights';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import styles from './EconomicCalendar.module.css';
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`)+n*86400000).toISOString().slice(0,10);
const shiftMonth = (day: string, n: number) => { const date = new Date(`${day.slice(0,7)}-01T00:00:00Z`); date.setUTCMonth(date.getUTCMonth()+n); return date.toISOString().slice(0,10); };
const monday = (day: string) => shift(day,-((new Date(`${day}T00:00:00Z`).getUTCDay()+6)%7));
const stateText = { scheduled:'발표 예정', pending:'결과 확인 중', released:'결과 확인', closed:'휴장' };
const MODES = [['week','주간'],['month','월간'],['results','발표 결과']] as const;
const FILTERS = [['all','전체'],['macro','경제지표'],['earnings','내 종목 실적'],['holiday','휴장일']] as const;
export function EconomicCalendarContent({ focusKey }: { focusKey?: string }) {
  const {data,error,symbols,retry}=useEconomicEvents();
  const [day,setDay]=useState(()=>kstDay(Date.now()));
  const [mode,setMode]=useState<'week'|'month'|'results'>('week');
  const [filter,setFilter]=useState('all');
  const focused = data?.events.find(e=>e.key===focusKey);
  const selectedDay = focused ? kstDay(focused.at) : day;
  const [manual,setManual]=useState(false);
  const activeDay = manual ? day : selectedDay;
  const chooseDay=(value:string)=>{setManual(true);setDay(value);};
  const start=monday(activeDay), end=shift(start,7);
  const events=(data?.events || []).filter(e=>filter==='all'||(filter==='macro'&&!['earnings','holiday'].includes(e.kind))||e.kind===filter);
  const visible=events.filter(e=>mode==='results' ? eventState(e)==='released' : mode==='week' ? kstDay(e.at)>=start&&kstDay(e.at)<end : kstDay(e.at)===activeDay).sort((a,b)=> mode==='results' ? Date.parse(b.at)-Date.parse(a.at):Date.parse(a.at)-Date.parse(b.at));
  const groups=[...new Set(visible.map(e=>kstDay(e.at)))];
  const monthStart=activeDay.slice(0,7)+'-01';
  const gridStart=shift(monthStart,-new Date(`${monthStart}T00:00:00Z`).getUTCDay());
  // A week with nothing left to announce points to the next scheduled release after it (same feed and filter, Korean time).
  const nextRelease = mode==='week' && data && filter!=='holiday' && !visible.some(e=>eventState(e)==='scheduled')
    ? events.filter(e=>e.kind!=='holiday'&&eventState(e)==='scheduled'&&kstDay(e.at)>=end).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))[0]
    : undefined;
  return <>
    <div className={styles.modeSwitch} role="group" aria-label="일정 보기 방식">{MODES.map(([value,label])=><button key={value} className={styles.button} aria-pressed={mode===value} onClick={()=>setMode(value)}>{label}</button>)}</div>
    <div className={styles.filters} role="group" aria-label="일정 종류">{FILTERS.map(([value,label])=><button key={value} className={styles.button} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}</button>)}</div>
    {mode!=='results' && <div className={styles.periodBar}><div className={styles.periodPicker}><button className={styles.button} aria-label="이전 기간" onClick={()=>chooseDay(mode==='week'?shift(activeDay,-7):shiftMonth(activeDay,-1))}><ChevronLeft size={18} aria-hidden="true" /></button><strong>{mode==='week'?`${dayLabelKo(start)} – ${dayLabelKo(shift(end,-1))}`:activeDay.slice(0,7).replace('-','년 ')+'월'}</strong><button className={styles.button} aria-label="다음 기간" onClick={()=>chooseDay(mode==='week'?shift(activeDay,7):shiftMonth(activeDay,1))}><ChevronRight size={18} aria-hidden="true" /></button></div><button className={styles.button} onClick={()=>chooseDay(kstDay(Date.now()))}>오늘</button></div>}
    {mode==='month' && <div className={styles.dates} aria-label="월간 날짜 선택">{['일','월','화','수','목','금','토'].map(d=><span key={d} className={styles.muted} style={{textAlign:'center'}}>{d}</span>)}{Array.from({length:42},(_,i)=>{const d=shift(gridStart,i), count=events.filter(e=>kstDay(e.at)===d).length;return <button className={styles.day} key={d} aria-pressed={d===activeDay} aria-label={`${dayLabelKo(d)} 일정 ${count}개`} data-outside={d.slice(0,7)!==activeDay.slice(0,7)} onClick={()=>chooseDay(d)}>{Number(d.slice(-2))}{count>0&&<span className={styles.dot}/>}</button>;})}</div>}
    {!data&&!error&&<p role="status" className={styles.muted}>발표 자료를 확인하고 있어요…</p>}
    {error&&<p role="alert">{error}<button className={styles.button} onClick={retry}>다시 시도</button></p>}
    {data&&!visible.length&&<p className={styles.muted}>이 기간에 확인된 일정이 없어요. {filter==='earnings'?'실적 일정은 제공처에서 확인된 미국 보유·관심 종목을 표시해요.':'기간이나 필터를 바꿔보세요.'}</p>}
    {groups.map(date=><section key={date}><h3 className={styles.dayHeading}>{dayLabelKo(date)} {new Intl.DateTimeFormat('ko-KR',{weekday:'long',timeZone:'Asia/Seoul'}).format(new Date(`${date}T12:00:00+09:00`))}</h3>{visible.filter(e=>kstDay(e.at)===date).map(event=><details className={styles.row} key={event.key} open={focusKey===event.key||undefined}><summary data-ui-disclosure="composite"><div className={styles.meta}><span>{eventTime(event)}</span><span className={styles.badge}>{stateText[eventState(event)]}</span>{event.symbol&&<span>내 종목</span>}</div><div className={styles.title}><span>{event.title}</span><ChevronDown className={styles.chevron} size={16} aria-hidden="true" /></div>{event.period&&<p className={styles.muted}>{event.period.replace('-','년 ')}월 지표</p>}</summary><EventExplanation event={event} symbols={symbols}/></details>)}</section>)}
    {nextRelease&&<button type="button" className={styles.nextRelease} onClick={()=>chooseDay(kstDay(nextRelease.at))}><span>다음 발표 · {dayLabelKo(kstDay(nextRelease.at))} {eventTime(nextRelease)} {nextRelease.title}</span><ChevronRight size={16} aria-hidden="true" /></button>}
    {data&&<div className={styles.footnote}><p>시간은 모두 한국 시간이에요 · {dayLabelKo(kstDay(data.checkedAt))} 자료 확인</p><p>일정은 바뀔 수 있어요. 발표 수치를 확인한 뒤에만 결과로 표시하고, 시장 반응을 발표 때문이라고 단정하지 않아요.</p>{data.warnings.map(w=><p key={w}>{w}</p>)}{symbols.length>30&&<p>실적 일정은 보유·관심 종목 중 30개까지만 확인해서 일부 종목은 빠졌어요.</p>}</div>}
  </>;
}

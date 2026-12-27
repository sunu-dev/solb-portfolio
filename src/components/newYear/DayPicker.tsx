'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { PLAIN_DAY, dayText, isRestDay, type NewYearDay } from '@/lib/newYear/days';
import { MAX_MARKS, NEW_YEAR, updateNewYearPage } from '@/lib/newYear/store';
import { dayOf, longDay } from '@/utils/kstDate';
import { Loop } from './CakeArt';
import styles from './diary.module.css';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const two = (value: number) => String(value).padStart(2, '0');
const withTime = (name: string, time?: string) => time ? `${name} ${time}` : name;

/** 2027년 달력. 날짜를 누르면 빨간 펜으로 동그라미가 그려지고, 아래에 그날 무엇이 있는지 적힌다. */
export default function DayPicker({ days, marks }: { days: readonly NewYearDay[]; marks: readonly string[] }) {
  const [month, setMonth] = useState(1), [fresh, setFresh] = useState<string | null>(null), [over, setOver] = useState(false);
  const on = (date: string) => days.filter(day => day.date === date);
  const lead = new Date(Date.UTC(NEW_YEAR, month - 1, 1)).getUTCDay(), last = new Date(Date.UTC(NEW_YEAR, month, 0)).getUTCDate();
  const toggle = (date: string) => {
    const full = !marks.includes(date) && marks.length >= MAX_MARKS;
    setOver(full);
    if (full) return;
    setFresh(marks.includes(date) ? null : date);
    updateNewYearPage(page => ({ ...page, marks: page.marks.includes(date) ? page.marks.filter(day => day !== date) : [...page.marks, date] }));
  };
  const circled = [...marks].sort();

  return <>
    <div className={styles.month}>
      <button type="button" aria-label="앞 달" disabled={month === 1} onClick={() => setMonth(value => value - 1)}><ChevronLeft size={24} aria-hidden="true" /></button>
      <b aria-live="polite">{month}월</b>
      <button type="button" aria-label="다음 달" disabled={month === 12} onClick={() => setMonth(value => value + 1)}><ChevronRight size={24} aria-hidden="true" /></button>
    </div>
    <div className={styles.cal}>
      {WEEKDAYS.map(name => <span key={name} aria-hidden="true">{name}</span>)}
      {Array.from({ length: lead }, (_, i) => <i key={`a${i}`} />)}
      {Array.from({ length: last }, (_, i) => {
        const date = `${NEW_YEAR}-${two(month)}-${two(i + 1)}`, events = on(date), marked = marks.includes(date);
        const rest = [0, 6].includes((lead + i) % 7) || events.some(isRestDay);
        return <button key={date} type="button" className={rest ? styles.rest : undefined} aria-pressed={marked} onClick={() => toggle(date)}
          aria-label={[longDay(dayOf(date)), ...events.map(event => withTime(dayText(event).name, event.time))].join(', ')}>
          {marked && <Loop day={date} fresh={fresh === date} />}{i + 1}{events.map(event => <em key={event.kind}>{dayText(event).tag}</em>)}
        </button>;
      })}
      {Array.from({ length: (7 - (lead + last) % 7) % 7 }, (_, i) => <i key={`z${i}`} />)}
    </div>
    {over && <p className={styles.over} role="status">동그라미는 세 번까지예요. 하나를 지우고 골라 주세요.</p>}
    {circled.length ? <ul className={styles.marks}>{circled.map(date => {
      const events = on(date), day = dayOf(date);
      return <li key={date}>
        <div>
          <b>{withTime(longDay(day), events[0]?.time)}</b>
          {events.length ? events.map((event, i) => { const { name, note } = dayText(event); return <p key={event.kind}>{withTime(name, i ? event.time : undefined)}. {note}.</p>; }) : <p>{PLAIN_DAY.note}.</p>}
        </div>
        <button type="button" aria-label={`${day.month}월 ${day.day}일 동그라미 지우기`} onClick={() => toggle(date)}><X size={18} aria-hidden="true" /></button>
      </li>;
    })}</ul> : <p className={styles.hint}>날짜를 누르면 빨간 펜으로 동그라미가 그려져요.</p>}
  </>;
}

import { addDays } from '@/utils/kstDate';
import { NEW_YEAR_PATH } from './copy';
import { PLAIN_DAY, dayText, type NewYearDay } from './days';
import { MAX_MARKS, NEW_YEAR } from './store';

/**
 * 동그라미 친 날을 휴대폰 달력에 넣는 파일(iCalendar, RFC 5545). 주소에 있는 날짜와 우리 일정표로만 만든다.
 * 적은 이유나 종목은 넣지 않는다.
 */
const PAGE = `https://joobi.kr${NEW_YEAR_PATH}`;

/** 주소의 d=2027-01-13,2027-01-28을 읽는다. 다른 해나 없는 날짜, 너무 많은 날은 받지 않는다. */
export function readMarkedDays(value: string | null): string[] | null {
  const days = [...new Set((value ?? '').split(','))].sort();
  const good = days.every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && day.startsWith(`${NEW_YEAR}-`) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && addDays(day, 0) === day);
  return good && days.length <= MAX_MARKS ? days : null;
}
export const icsHref = (days: readonly string[]) => `${NEW_YEAR_PATH}/days.ics?d=${[...days].sort().join(',')}`;

const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
/** 한 줄은 75바이트까지다. 한글 한 글자는 3바이트라 글자 사이에서 끊는다. */
function fold(line: string): string {
  const lines = ['']; let size = 0;
  for (const letter of line) {
    const bytes = new TextEncoder().encode(letter).length;
    if (size + bytes > 74) { lines.push(' '); size = 1; }
    lines[lines.length - 1] += letter; size += bytes;
  }
  return lines.join('\r\n');
}

export function newYearIcs(marks: readonly string[], days: readonly NewYearDay[], now: number): string {
  const event = (date: string, day?: NewYearDay) => {
    const name = day ? dayText(day).name : '새해에 적은 장 다시 펼치기', note = day ? dayText(day).note : PLAIN_DAY.note, at = day?.at ? Date.parse(day.at) : null;
    return [
      'BEGIN:VEVENT', `UID:${date}-${day?.kind ?? 'page'}@joobi.kr`, `DTSTAMP:${stamp(now)}`,
      ...(at === null ? [`DTSTART;VALUE=DATE:${date.replaceAll('-', '')}`, `DTEND;VALUE=DATE:${addDays(date, 1).replaceAll('-', '')}`, 'TRANSP:TRANSPARENT'] : [`DTSTART:${stamp(at)}`, `DTEND:${stamp(at + 30 * 60000)}`]),
      `SUMMARY:${escape(name)}`, `DESCRIPTION:${escape(`${note}.\n새해에 적은 장 펼치기: ${PAGE}`)}`, `URL:${PAGE}`,
      // 하루 종일 일정은 그날 아침 9시, 시각이 있는 일정은 10분 전에 알린다.
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(name)}`, `TRIGGER:${at === null ? 'PT9H' : '-PT10M'}`, 'END:VALARM', 'END:VEVENT',
    ];
  };
  const events = [...marks].sort().flatMap(date => { const on = days.filter(day => day.date === date); return on.length ? on.flatMap(day => event(date, day)) : event(date); });
  return `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//joobi.kr//New Year//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...events, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;
}

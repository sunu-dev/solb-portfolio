import type { Metadata } from 'next';
import { NextMark, NextRelease } from '@/components/public/CalendarLive';
import { Offer, OtherCalendars, Questions, Sources } from '@/components/public/CalendarParts';
import { MarketNow } from '@/components/public/MarketLive';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { nextIndex } from '@/lib/nextOccurrence';
import { plainName } from '@/lib/publicCalendar';
import { usClosurePage } from '@/lib/publicClosures';
import { US_HOLIDAY_MEANING, US_HOLIDAY_QUESTIONS, US_HOLIDAY_SOURCES } from '@/lib/publicHolidayCopy';
import { publicMetadata } from '@/lib/publicMetadata';
import { dayOf } from '@/utils/kstDate';
import calendar from '@/components/public/Calendar.module.css';
import styles from '@/components/public/PublicPage.module.css';

export const revalidate = 3600;
const PATH = '/calendar/us-holidays';
/** 첫 칸에 달이 있으니 표에서는 '18일 밤 ~ 19일 새벽'으로 줄인다. */
const nightOnly = (span: string | null) => span?.replace(/^\d+월 /, '');
const load = async () => { const now = Date.now(); return { now, page: usClosurePage(now) }; };

export async function generateMetadata(): Promise<Metadata> {
  const { page: { year, rows, early } } = await load();
  const days = rows.filter(row => row.date.startsWith(`${year}-`)).map(row => dayOf(row.date)).map(day => `${day.month}월 ${day.day}일`);
  return publicMetadata({
    title: `${year}년 미국 주식 휴장일 — 한국시간과 일찍 닫는 날`,
    description: `${year}년 미국 증시가 쉬는 날 ${days.length}일을 한국에서 보는 밤으로 풀었어요. ${days.join(', ')}(미국 날짜). ${early.length ? `일찍 닫는 날 ${early.length}번도 함께 볼 수 있어요.` : ''}`.trim(),
    path: PATH,
  });
}

export default async function UsHolidaysPage() {
  const { now, page: { year, rows, early } } = await load();
  const items = rows.map(row => ({ at: row.at, timeKnown: false, time: '', note: `${row.label} · ${row.span}에는 정규장이 열리지 않아요.` }));
  const next = nextIndex(items, now), heading = `${year}년 미국 주식 휴장일`;
  const names = [...new Set(rows.filter(row => row.date.startsWith(`${year}-`)).map(row => plainName(row.label)))].filter(name => US_HOLIDAY_MEANING[name]);
  return (
    <PublicPage trail={[{ name: '주식 일정', path: '/calendar' }, { name: '미국 휴장일', path: PATH }]}>
      <div className={styles.columns}>
        <article>
          <h1 className={styles.title}>{heading}</h1>
          <p className={styles.lead}>미국 증시가 쉬는 날이에요. 미국 날짜로 쉬기 때문에, 한국에서는 그날 밤부터 다음 날 새벽까지 정규장이 열리지 않아요.</p>

          <section className={calendar.answer} aria-label="다음 휴장일">
            <NextRelease items={items} initial={next} label="다음 휴장일" done="올해 휴장일이 모두 지났어요. 다음 해 일정이 나오면 바로 채울게요." />
            <MarketNow market="US" />
          </section>

          <section className={styles.section} aria-labelledby="schedule">
            <h2 id="schedule">{year}년에는 {rows.filter(row => row.date.startsWith(`${year}-`)).length}일을 쉬어요</h2>
            <table className={calendar.table}>
              <caption className="sr-only">{year}년 미국 증시 휴장일과 한국에서 쉬는 밤</caption>
              <thead><tr><th scope="col">미국 날짜</th><th scope="col">쉬는 까닭</th><th scope="col">한국에서 쉬는 밤</th></tr></thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.date}><th scope="row">{row.year && <small>{row.year}</small>}{row.day}<NextMark items={items} index={index} initial={next} /></th><td>{row.label}</td><td>{nightOnly(row.span)}</td></tr>
                ))}
              </tbody>
            </table>
            <SharePage title={heading} path={PATH} />
          </section>

          {early.length > 0 && (
            <section className={styles.section} aria-labelledby="early">
              <h2 id="early">일찍 닫는 날</h2>
              <p>큰 명절 앞뒤에는 정규장이 세 시간 일찍 끝나요. 밤에 주문을 넣는다면 닫는 시각을 먼저 봐요.</p>
              <table className={calendar.table}>
                <caption className="sr-only">{year}년 미국 정규장이 일찍 끝나는 날</caption>
                <thead><tr><th scope="col">미국 날짜</th><th scope="col">한국에서 닫는 시각</th></tr></thead>
                <tbody>{early.map(row => <tr key={row.at}><th scope="row">{row.day}</th><td>{row.closes}</td></tr>)}</tbody>
              </table>
            </section>
          )}

          <section className={styles.section} aria-labelledby="names">
            <h2 id="names">이름이 낯선 휴일 풀이</h2>
            <dl className={styles.points}>{names.map(name => <div key={name}><dt>{name}</dt><dd>{US_HOLIDAY_MEANING[name]}</dd></div>)}</dl>
          </section>

          <Offer title="쉬는 날에도 내 종목 소식은 볼 수 있어요" ask="미국 증시가 쉬는 날에는 내 미국 주식 가격이 왜 그대로예요?" />
          <Questions items={US_HOLIDAY_QUESTIONS} />
          <Sources items={US_HOLIDAY_SOURCES} checkedOn="2026년 12월 27일" />
        </article>
        <OtherCalendars current={PATH} />
      </div>
    </PublicPage>
  );
}

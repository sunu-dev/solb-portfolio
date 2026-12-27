import type { Metadata } from 'next';
import Link from 'next/link';
import { NextRelease, TopicCard, Upcoming } from '@/components/public/CalendarLive';
import { Offer, Sources } from '@/components/public/CalendarParts';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { nextIndex } from '@/lib/nextOccurrence';
import { RELEASE_SLUGS, type CalendarEntry } from '@/lib/publicCalendar';
import { RELEASE_COPY } from '@/lib/publicCalendarCopy';
import { loadYearPage } from '@/lib/publicCalendarData';
import { KR_HOLIDAY_SOURCES, US_HOLIDAY_SOURCES } from '@/lib/publicHolidayCopy';
import { publicMetadata } from '@/lib/publicMetadata';
import calendar from '@/components/public/Calendar.module.css';
import styles from '@/components/public/PublicPage.module.css';

export const revalidate = 3600;
const PATH = '/calendar';

export async function generateMetadata(): Promise<Metadata> {
  const { year } = await loadYearPage();
  return publicMetadata({
    title: `${year}년 주식 일정 — 미국 CPI·FOMC·금통위·휴장일 한국시간`,
    description: `${year}년 미국 CPI·고용보고서·PCE 발표, FOMC와 한국은행 금리 결정, 한국·미국 증시 휴장일을 한국시간으로 한곳에 모았어요. 발표가 끝나면 결과도 함께 볼 수 있어요.`,
    path: PATH,
  });
}

const monthOf = (entry: CalendarEntry) => entry.date.slice(0, 7);
const MARKET_CARDS = [
  { slug: 'kr-holidays', name: '한국 휴장일', blurb: '한국 증시가 쉬는 날과 새해 개장 시각' },
  { slug: 'us-holidays', name: '미국 휴장일', blurb: '한국에서 어느 밤에 쉬는지까지' },
] as const;
const HOUR_CARDS = [
  { slug: 'kr-hours', name: '한국 거래시간', blurb: '정규장부터 저녁 8시 애프터마켓까지', face: { top: '한국', main: '9시', bottom: '정규장 시작' } },
  { slug: 'us-hours', name: '미국 거래시간', blurb: '한국 시간으로 본 정규장과 서머타임', face: { top: '미국', main: '밤', bottom: '한국 시간' } },
] as const;

export default async function CalendarPage() {
  const { year, entries, next, topics, checkedOn, now } = await loadYearPage();
  const months = [...Map.groupBy(entries, monthOf)];
  // 브라우저에는 가까운 일정만 보낸다. 화면이 며칠 전 것이어도 다음 일정을 고를 수 있을 만큼이다.
  const items = entries.slice(Math.max(0, next), next + 24).map(({ at, timeKnown, time, label, slug }) => ({ at, timeKnown, time, note: label, href: `${PATH}/${slug}` }));
  const heading = `${year}년 주식 일정`;
  return (
    <PublicPage trail={[{ name: '주식 일정', path: PATH }]}>
      <div className={styles.single}>
        <h1 className={styles.title}>{heading}</h1>
        <p className={styles.lead}>미국 물가와 금리 발표, 한국은행의 금리 결정, 두 나라 증시가 쉬는 날을 한국 시간으로 모았어요. 궁금한 일정을 누르면 무엇을 봐야 하는지 쉬운 말로 이어져요.</p>

        <section className={`${calendar.answer} ${calendar.answerWide}`} aria-label="가까운 일정">
          <NextRelease items={items} initial={nextIndex(items, now)} label="가장 가까운 일정" done="올해 일정이 모두 끝났어요. 다음 해 일정이 나오면 바로 채울게요." />
          <Upcoming items={items} initial={nextIndex(items, now)} />
        </section>

        <section className={styles.section} aria-labelledby="topics">
          <h2 id="topics">어떤 일정이 궁금하세요?</h2>
          <ul className={calendar.topics}>
            {RELEASE_SLUGS.map(slug => (
              <li key={slug}><TopicCard href={`${PATH}/${slug}`} name={RELEASE_COPY[slug].name} blurb={RELEASE_COPY[slug].blurb} items={topics[slug]} initial={nextIndex(topics[slug], now)} /></li>
            ))}
            {MARKET_CARDS.map(({ slug, name, blurb }) => {
              const closed = entries.filter(entry => entry.slug === slug && !entry.time).map(({ at, timeKnown, time }) => ({ at, timeKnown, time }));
              return <li key={slug}><TopicCard href={`${PATH}/${slug}`} name={name} blurb={blurb} items={closed} initial={nextIndex(closed, now)} /></li>;
            })}
            {HOUR_CARDS.map(({ slug, name, blurb, face }) => <li key={slug}><TopicCard href={`${PATH}/${slug}`} name={name} blurb={blurb} face={face} /></li>)}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="months">
          <h2 id="months">달마다 모아 보기</h2>
          <p>날짜와 시각은 모두 한국 기준이에요. 미국 휴장일만 미국 날짜예요.</p>
          <SharePage title={heading} path={PATH} />
          <div className={calendar.months}>
            {months.map(([month, list]) => (
              <section key={month} className={calendar.month} aria-labelledby={`m-${month}`}>
                <h3 id={`m-${month}`}>{month.startsWith(`${year}-`) ? '' : `${month.slice(0, 4)}년 `}{Number(month.slice(5))}월</h3>
                <ul>
                  {list.map(entry => (
                    <li key={entry.key} data-market={entry.label.includes('휴장') ? 'closed' : undefined}>
                      <span>{entry.day}</span><span>{entry.time}</span><Link href={`${PATH}/${entry.slug}`} prefetch={false}>{entry.label}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </section>

        <Offer title="이 일정이 내 종목에는 어떤 의미일까요?" ask="이번 달에 내가 알아둘 주식 일정은 뭐가 있어요?" />
        <Sources checkedOn={checkedOn} items={[...RELEASE_SLUGS.map(slug => RELEASE_COPY[slug].sources[0]), KR_HOLIDAY_SOURCES[0], US_HOLIDAY_SOURCES[0]]} />
      </div>
    </PublicPage>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AwaitingResult, NextMark, NextRelease, RefreshAfterRelease } from '@/components/public/CalendarLive';
import { FlowStories, Offer, OtherCalendars, Questions, Sources } from '@/components/public/CalendarParts';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import TrendChart from '@/components/public/TrendChart';
import readingUI from '@/components/ui/ReadingUI.module.css';
import { RELEASE_SLUGS, type ReleaseSlug } from '@/lib/publicCalendar';
import { RELEASE_COPY } from '@/lib/publicCalendarCopy';
import { loadReleasePage, type ReleasePage, type ReleaseRow } from '@/lib/publicCalendarData';
import { publicMetadata } from '@/lib/publicMetadata';
import { kstDate } from '@/utils/kstDate';
import calendar from '@/components/public/Calendar.module.css';
import styles from '@/components/public/PublicPage.module.css';

// 공식 일정은 한 시간, 발표 수치는 15분 보관한다(economicFeed.ts). 이 화면은 짧은 쪽을 따른다. 내용이 같으면 새로 저장되지 않는다.
export const revalidate = 3600;
export const dynamicParams = false;
export const generateStaticParams = () => RELEASE_SLUGS.map(slug => ({ slug }));

type Params = { params: Promise<{ slug: string }> };
const read = async ({ params }: Params) => {
  const { slug } = await params;
  return RELEASE_SLUGS.find(name => name === slug) ?? null;
};

export async function generateMetadata(props: Params): Promise<Metadata> {
  const slug = await read(props);
  if (!slug) return {};
  const { year, rows } = await loadReleasePage(slug), copy = RELEASE_COPY[slug];
  const days = rows.map(row => kstDate(row.at)).filter(day => day.year === year).map(day => `${day.month}월 ${day.day}일`);
  return publicMetadata({ title: `${year}년 ${copy.metaTitle}`, description: copy.metaDescription(year, days.join(', '), days.length), path: `/calendar/${slug}` });
}

/** 답 아래에 붙는 한 줄. 이번에 나오는 것이 무엇인지. */
function noteOf(slug: ReleaseSlug, { subject, mark }: ReleaseRow): string {
  if (slug === 'bok') return '한국은행은 날짜만 미리 알려요. 보통 그날 오전에 결과가 나와요.';
  if (slug === 'fomc') return `미국 날짜로 ${subject}에 열리는 회의의 결과예요.${mark ? ' 점도표도 함께 나와요.' : ''}`;
  return slug === 'us-jobs' ? `${subject}의 일자리 수와 실업률이 나와요.` : `${subject} 물가가 나와요.`;
}

function ScheduleTable({ page }: { page: ReleasePage }) {
  const copy = RELEASE_COPY[page.slug], times = page.rows.map(({ at, timeKnown }) => ({ at, timeKnown }));
  return (
    <table className={calendar.table}>
      <caption className="sr-only">{page.year}년 {copy.heading}과 결과. 날짜와 시각은 한국 기준이에요.</caption>
      <thead><tr><th scope="col">한국 날짜</th>{copy.subjectHead && <th scope="col">{copy.subjectHead}</th>}<th scope="col">{copy.resultHead}</th></tr></thead>
      <tbody>
        {page.rows.map((row, index) => (
          <tr key={row.key}>
            <th scope="row">{row.day}<NextMark items={times} index={index} initial={page.next} /><span className={calendar.time}>{row.time}</span></th>
            {copy.subjectHead && <td>{row.subject}{row.mark && <span className={calendar.mark}>{row.mark}</span>}</td>}
            <td>{row.result
              ? <><strong>{row.result.main}</strong>{row.result.sub && <small>{row.result.sub}</small>}</>
              : <AwaitingResult item={times[index]} come={row.come} href={row.sourceUrl} />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Trend({ page }: { page: ReleasePage }) {
  const copy = RELEASE_COPY[page.slug], { trend, missing } = page;
  if (!trend) return null;
  const first = trend.points[0], last = trend.points.findLast(point => point.value !== null)!;
  // 2025년 10월에는 미국 정부 업무가 멈춰 노동통계국이 물가를 조사하지 못했다. 그래서 2026년 10월은 1년 전과 비교할 수 없다.
  const shutdown = page.slug === 'us-cpi' && missing.includes('2026년 10월');
  return (
    <section className={styles.section} aria-labelledby="trend">
      <h2 id="trend">{copy.trendTitle}</h2>
      <TrendChart points={trend.points} step={trend.step} summary={`${copy.trendTitle}. ${first.label} ${first.text}에서 ${last.label} ${last.text}.`} />
      <p className={calendar.chartNote}>{copy.trendNote}{shutdown
        ? ' 2026년 10월은 비교할 1년 전 숫자가 없어 비어 있어요. 2025년 10월에 미국 정부 업무가 멈춰 물가를 조사하지 못했어요.'
        : missing.length ? ` ${missing.join(', ')}은 비교할 숫자가 없어 비어 있어요.` : ''}</p>
      <div className={styles.folds}>
        <details className={styles.fold}>
          <summary className={readingUI.disclosure}>숫자로 보기</summary>
          <table className={calendar.table}>
            <caption className="sr-only">{copy.trendTitle}</caption>
            <thead><tr><th scope="col">{trend.step ? '정한 날' : '어느 달'}</th><th scope="col">{trend.step ? '금리' : '숫자'}</th></tr></thead>
            <tbody>{trend.points.toReversed().map(point => <tr key={point.label}><th scope="row">{point.label}</th><td>{point.text}</td></tr>)}</tbody>
          </table>
        </details>
      </div>
    </section>
  );
}

export default async function ReleaseCalendarPage(props: Params) {
  const slug = await read(props);
  if (!slug) notFound();
  const page = await loadReleasePage(slug), copy = RELEASE_COPY[slug];
  const heading = `${page.year}년 ${copy.heading}`, path = `/calendar/${slug}`, decision = slug === 'fomc' || slug === 'bok';
  const items = page.rows.map(row => ({ at: row.at, timeKnown: row.timeKnown, time: row.time, note: noteOf(slug, row) }));
  return (
    <PublicPage trail={[{ name: '주식 일정', path: '/calendar' }, { name: copy.name, path }]}>
      <div className={styles.columns}>
        <article>
          <h1 className={styles.title}>{heading}</h1>
          <p className={styles.lead}>{copy.lead}</p>

          <section className={calendar.answer} aria-label={decision ? '다음 결정과 최근 결과' : '다음 발표와 최근 결과'}>
            <NextRelease items={items} initial={page.next} label={decision ? '다음 결정' : '다음 발표'} done="올해 일정이 모두 끝났어요. 다음 일정이 나오면 바로 채울게요." />
            {page.latest && (
              <dl className={calendar.latest}>
                <dt>최근 결과 <span>{page.latest.title}</span></dt>
                <dd className={calendar.latestValue}>{page.latest.value}</dd>
                <dd>{[page.latest.meaning, page.latest.detail].filter(Boolean).join(' ')}</dd>
              </dl>
            )}
          </section>

          <section className={styles.section} aria-labelledby="schedule">
            <h2 id="schedule">{page.year}년 {decision ? '결정일' : '발표일'}, 한국 시간으로</h2>
            <ScheduleTable page={page} />
            <RefreshAfterRelease unanswered={page.rows.filter(row => !row.result).map(row => row.at)} />
            <SharePage title={heading} path={path} />
          </section>

          <Trend page={page} />

          <section className={styles.section} aria-labelledby="why">
            <h2 id="why">{decision ? '이 결정을 왜 볼까요?' : '이 숫자를 왜 볼까요?'}</h2>
            <p>{copy.why}</p>
          </section>

          <section className={styles.section} aria-labelledby="flow">
            <h2 id="flow">{copy.flowTitle}</h2>
            <FlowStories stories={copy.flows} />
          </section>

          <section className={styles.section} aria-labelledby="watch">
            <h2 id="watch">발표가 나오면 무엇을 볼까요?</h2>
            <dl className={styles.points}>
              {copy.watch.map(({ title, body }) => <div key={title}><dt>{title}</dt><dd>{body}</dd></div>)}
            </dl>
          </section>

          <section className={styles.section} aria-labelledby="mine">
            <h2 id="mine">내 종목과는 어떻게 이어질까요?</h2>
            <p>{copy.mine}</p>
          </section>

          <Offer title="내가 고른 종목으로 이어서 볼까요?" ask={copy.ask} />
          <Questions items={copy.faqs} />
          <Sources items={copy.sources} checkedOn={page.checkedOn} />
        </article>
        <OtherCalendars current={path} />
      </div>
    </PublicPage>
  );
}

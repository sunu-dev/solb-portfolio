import type { Metadata } from 'next';
import { NextMark, NextRelease } from '@/components/public/CalendarLive';
import { Offer, OtherCalendars, Questions, Sources } from '@/components/public/CalendarParts';
import { MarketNow } from '@/components/public/MarketLive';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { nextIndex } from '@/lib/nextOccurrence';
import { krClosurePage, type ClosureRow } from '@/lib/publicClosures';
import { KR_HOLIDAY_SOURCES, krHolidayQuestions } from '@/lib/publicHolidayCopy';
import { publicMetadata } from '@/lib/publicMetadata';
import { dayOf } from '@/utils/kstDate';
import calendar from '@/components/public/Calendar.module.css';
import styles from '@/components/public/PublicPage.module.css';

export const revalidate = 3600;
const PATH = '/calendar/kr-holidays';
const load = async () => { const now = Date.now(); return { now, page: krClosurePage(now) }; };

/** '설날 대체'처럼 줄인 이름을 풀어 쓴다. */
const fullName = (label: string) => label.replace(/ 대체$/, ' 대체공휴일');
const listed = (rows: ClosureRow[], year: number) => rows.filter(row => row.date.startsWith(`${year}-`)).map(row => dayOf(row.date)).map(day => `${day.month}월 ${day.day}일`);

export async function generateMetadata(): Promise<Metadata> {
  const { page: { year, rows } } = await load(), days = listed(rows, year);
  return publicMetadata({
    title: `${year}년 주식 휴장일 — 한국 증시 쉬는 날과 새해 개장 시간`,
    description: `${year}년 한국 주식시장이 쉬는 평일 ${days.length}일을 모았어요. ${days.join(', ')}. 새해 첫 거래일 개장 시각과 연휴에 판 주식의 돈이 들어오는 날도 볼 수 있어요.`,
    path: PATH,
  });
}

export default async function KrHolidaysPage() {
  const { now, page } = await load(), { year, rows, weekend, opening, settlement } = page;
  const items = rows.map(row => ({ at: row.at, timeKnown: false, time: '', note: `${fullName(row.label)}${row.span ? ` · ${row.span}, ${row.days}일 동안 쉬어요.` : ' · 하루 쉬어요.'}` }));
  const next = nextIndex(items, now), heading = `${year}년 한국 주식 휴장일`;
  return (
    <PublicPage trail={[{ name: '주식 일정', path: '/calendar' }, { name: '한국 휴장일', path: PATH }]}>
      <div className={styles.columns}>
        <article>
          <h1 className={styles.title}>{heading}</h1>
          <p className={styles.lead}>한국 증시가 쉬는 날에는 주식을 사고팔 수 없어요. 토요일과 일요일은 늘 쉬고, 평일에는 공휴일과 한 해의 마지막 날에 쉬어요.</p>

          <section className={calendar.answer} aria-label="다음 휴장일">
            <NextRelease items={items} initial={next} label="다음 휴장일" done="올해 휴장일이 모두 지났어요. 다음 해 일정이 나오면 바로 채울게요." />
            <MarketNow market="KR" />
          </section>

          <section className={styles.section} aria-labelledby="schedule">
            <h2 id="schedule">{year}년에 쉬는 평일은 {listed(rows, year).length}일이에요</h2>
            <table className={calendar.table}>
              <caption className="sr-only">{year}년 한국 증시 휴장일</caption>
              <thead><tr><th scope="col">날짜</th><th scope="col">쉬는 까닭</th><th scope="col">주말까지 이어서</th></tr></thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.date}>
                    <th scope="row">{row.year && <small>{row.year}</small>}{row.day}<NextMark items={items} index={index} initial={next} /></th>
                    <td>{fullName(row.label)}</td>
                    <td>{row.span ? <><span className={calendar.keep}>{row.span}</span> ({row.days}일간)</> : '하루'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <SharePage title={heading} path={PATH} />
          </section>

          <section className={styles.section} aria-labelledby="opening">
            <h2 id="opening">새해 첫 거래일은 {opening.first}{opening.opensAt && `, ${opening.opensAt}에 열어요`}</h2>
            <p>{year - 1}년의 마지막 거래일은 {opening.last}이에요. {opening.rest}, {opening.days}일 동안 쉬고 {opening.first}에 다시 열어요. {opening.opensAt
              ? `이날은 증시 개장식이 있어 평소보다 한 시간 늦은 ${opening.opensAt}에 열고, 닫는 시각은 ${opening.closesAt}으로 같아요. 넥스트레이드의 아침 프리마켓도 이날은 열리지 않아요.`
              : '새해 첫 거래일은 보통 한 시간 늦게 열어요. 거래소가 시각을 알리면 채울게요.'}</p>
          </section>

          <section className={styles.section} aria-labelledby="weekend">
            <h2 id="weekend">주말과 겹친 공휴일은 언제 쉬나요?</h2>
            <p>대체공휴일이 정해진 공휴일은 다음 평일에 하루 더 쉬어요. ‘없음’이라고 적힌 날은 따로 쉬지 않아요.</p>
            <table className={calendar.table}>
              <caption className="sr-only">{year}년에 주말과 겹친 공휴일과 대신 쉬는 날</caption>
              <thead><tr><th scope="col">공휴일</th><th scope="col">겹친 날</th><th scope="col">대신 쉬는 날</th></tr></thead>
              <tbody>{weekend.map(row => <tr key={row.name}><th scope="row">{row.name}</th><td>{row.days}</td><td>{row.instead}</td></tr>)}</tbody>
            </table>
          </section>

          {settlement && (
            <section className={styles.section} aria-labelledby="money">
              <h2 id="money">쉬는 날이 끼면 돈은 언제 들어올까요?</h2>
              <p>한국 주식을 팔면 돈은 두 거래일 뒤에 들어와요. 쉬는 날은 세지 않아서, 연휴 앞에 팔면 그만큼 더 기다려요.</p>
              <div className={styles.example}><p><strong>예를 들면</strong>{settlement.name} 연휴 앞 {settlement.sold}에 판 주식의 돈은 {settlement.paid}에 들어와요. 연휴에 쓸 돈이라면 날짜를 미리 세어 두면 좋아요.</p></div>
            </section>
          )}

          <Offer title="쉬는 날에도 내 종목 소식은 볼 수 있어요" ask="한국 증시가 쉬는 동안 나온 소식은 다음 날 주가에 어떻게 반영돼요?" />
          <Questions items={krHolidayQuestions(page)} />
          <Sources items={KR_HOLIDAY_SOURCES} checkedOn="2026년 12월 27일" />
        </article>
        <OtherCalendars current={PATH} />
      </div>
    </PublicPage>
  );
}

import type { Metadata } from 'next';
import { Offer, OtherCalendars, Questions, Sources } from '@/components/public/CalendarParts';
import { MarketNow, UsRegularHours, UsSessionBoard } from '@/components/public/MarketLive';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { US_SESSIONS, US_SHIFT, usSessionTime } from '@/config/usTradingHours';
import { usSeason } from '@/lib/publicClosures';
import { US_HOURS_QUESTIONS, US_HOURS_SOURCES } from '@/lib/publicHolidayCopy';
import { publicMetadata } from '@/lib/publicMetadata';
import { easternToKstMinutes } from '@/utils/marketStatus';
import calendar from '@/components/public/Calendar.module.css';
import styles from '@/components/public/PublicPage.module.css';

export const revalidate = 3600;
const PATH = '/calendar/us-hours', HEADING = '미국 주식 거래시간, 한국 시간으로';
const load = async () => { const now = Date.now(); return { shift: easternToKstMinutes(new Date(now)), season: usSeason(now) }; };

export async function generateMetadata(): Promise<Metadata> {
  const { season } = await load();
  return publicMetadata({
    title: '미국 주식 거래시간 (한국시간) — 서머타임·프리마켓·주간거래',
    description: `미국 정규장은 한국 시간으로 밤 11시 30분~다음 날 오전 6시, 서머타임에는 밤 10시 30분~새벽 5시예요. ${season.year}년 서머타임은 ${season.start}부터 ${season.end}까지예요. 프리마켓·애프터마켓·주간거래 시각도 볼 수 있어요.`,
    path: PATH,
  });
}

export default async function UsHoursPage() {
  const { shift, season } = await load();
  return (
    <PublicPage trail={[{ name: '주식 일정', path: '/calendar' }, { name: '미국 거래시간', path: PATH }]}>
      <div className={styles.columns}>
        <article>
          <h1 className={styles.title}>{HEADING}</h1>
          <p className={styles.lead}>미국 주식의 정규장은 한국 시간으로 밤에 열려 다음 날 아침에 닫아요. 미국이 봄부터 가을까지 쓰는 서머타임 기간에는 한 시간 일찍 열고 일찍 닫아요.</p>

          <section className={calendar.answer} aria-label="정규장 시각">
            <UsRegularHours initial={shift} />
            <MarketNow market="US" />
          </section>

          <section className={styles.section} aria-labelledby="day">
            <h2 id="day">미국 증시의 하루를 한국 시계로</h2>
            <UsSessionBoard initial={shift} />
          </section>

          <section className={styles.section} aria-labelledby="season">
            <h2 id="season">서머타임에는 한 시간 빨라요</h2>
            <p>{season.year}년 서머타임은 미국 날짜로 {season.start}에 시작해 {season.end}에 끝나요. 한국에서는 {season.firstSummerNight} 밤부터 밤 10시 30분에 열고, {season.firstWinterNight} 밤부터 다시 밤 11시 30분에 열어요.</p>
            <table className={calendar.table}>
              <caption className="sr-only">미국 주식 거래시간. 겨울과 서머타임을 한국 시간으로 비교</caption>
              <thead><tr><th scope="col">구간</th><th scope="col">겨울 시간</th><th scope="col">서머타임</th></tr></thead>
              <tbody>{US_SESSIONS.map(session => <tr key={session.label}><th scope="row">{session.label}</th><td>{usSessionTime(session, US_SHIFT.winter)}</td><td>{usSessionTime(session, US_SHIFT.summer)}</td></tr>)}</tbody>
            </table>
            <SharePage title={HEADING} path={PATH} />
          </section>

          <section className={styles.section} aria-labelledby="care">
            <h2 id="care">정규장 밖에서 거래할 때 알아둘 점</h2>
            <dl className={styles.points}>
              <div><dt>거래하는 사람이 적어요</dt><dd>사려는 가격과 팔려는 가격의 차이가 벌어질 수 있어요. 원하는 가격에 바로 거래되지 않거나, 적은 주문에도 가격이 크게 움직일 수 있어요.</dd></div>
              <div><dt>낮에 본 가격과 밤 가격은 다를 수 있어요</dt><dd>주간거래 가격은 그 시간에 모인 사람들이 정한 가격이에요. 밤에 정규장이 열리면 더 많은 사람이 참여하면서 달라질 수 있어요.</dd></div>
              <div><dt>환율도 함께 움직여요</dt><dd>미국 주식은 달러로 사고팔아요. 주가가 그대로여도 원·달러 환율이 바뀌면 원화로 본 금액이 달라져요.</dd></div>
            </dl>
          </section>

          <Offer title="내 미국 주식은 밤사이 어땠을까요?" ask="미국 주식의 프리마켓 가격과 정규장 가격은 왜 달라요?" />
          <Questions items={US_HOURS_QUESTIONS} />
          <Sources items={US_HOURS_SOURCES} checkedOn="2026년 12월 27일" />
        </article>
        <OtherCalendars current={PATH} />
      </div>
    </PublicPage>
  );
}

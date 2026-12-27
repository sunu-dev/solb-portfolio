import { Offer, OtherCalendars, Questions, Sources } from '@/components/public/CalendarParts';
import { MarketNow, SessionBoard, type BoardRow } from '@/components/public/MarketLive';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { KRX_SESSIONS, NXT_SESSIONS, krSessionTime, type TradingSession } from '@/config/krTradingHours';
import { KR_HOURS_QUESTIONS, KR_HOURS_SOURCES } from '@/lib/publicHolidayCopy';
import { publicMetadata } from '@/lib/publicMetadata';
import calendar from '@/components/public/Calendar.module.css';
import styles from '@/components/public/PublicPage.module.css';

const PATH = '/calendar/kr-hours', HEADING = '한국 주식 거래시간';
export const metadata = publicMetadata({
  title: '한국 주식 거래시간 — 정규장·프리마켓·애프터마켓 시간표',
  description: '정규장은 오전 9시~오후 3시 30분이에요. 2026년 9월 14일부터 한국거래소도 오후 4시~저녁 8시 애프터마켓을 열어요. 넥스트레이드 프리마켓과 시간외 종가까지 한 표로 볼 수 있어요.',
  path: PATH,
});

const rowsOf = (sessions: TradingSession[]): BoardRow[] => sessions.map(session => ({ ...session, time: krSessionTime(session) }));
const AXIS = { from: 480, to: 1200, ticks: [[480, '오전 8시'], [720, '낮 12시'], [960, '오후 4시'], [1200, '저녁 8시']] as [number, string][], market: 'KR' as const };

export default function KrHoursPage() {
  return (
    <PublicPage trail={[{ name: '주식 일정', path: '/calendar' }, { name: '한국 거래시간', path: PATH }]}>
      <div className={styles.columns}>
        <article>
          <h1 className={styles.title}>{HEADING}</h1>
          <p className={styles.lead}>한국 주식은 평일 낮 정규장에서 가장 많이 거래돼요. 2026년 9월 14일부터는 한국거래소에서도 저녁 8시까지 거래할 수 있어요.</p>

          <section className={calendar.answer} aria-label="정규장 시각">
            <p className={calendar.nextLabel}>정규장</p>
            <p className={calendar.bigTime}>오전 9시 ~ 오후 3시 30분</p>
            <MarketNow market="KR" />
          </section>

          <section className={styles.section} aria-labelledby="krx">
            <h2 id="krx">한국거래소의 하루</h2>
            <p>코스피와 코스닥을 운영하는 곳이에요. 대부분의 종목이 여기에서 거래돼요.</p>
            <SessionBoard rows={rowsOf(KRX_SESSIONS)} {...AXIS} />
          </section>

          <section className={styles.section} aria-labelledby="nxt">
            <h2 id="nxt">넥스트레이드의 하루</h2>
            <p>한국거래소와 함께 문을 여는 또 하나의 거래소예요. 정해 둔 종목만 거래할 수 있고, 같은 주식이라 어느 쪽에서 사도 똑같아요.</p>
            <SessionBoard rows={rowsOf(NXT_SESSIONS)} {...AXIS} />
            <SharePage title={HEADING} path={PATH} />
          </section>

          <section className={styles.section} aria-labelledby="late">
            <h2 id="late">저녁에 거래할 때 알아둘 점</h2>
            <dl className={styles.points}>
              <div><dt>가격이 크게 움직일 수 있어요</dt><dd>낮보다 거래하는 사람이 적어요. 사려는 가격과 팔려는 가격의 차이가 벌어지거나, 적은 주문에도 가격이 크게 움직일 수 있어요.</dd></div>
              <div><dt>하루에 움직일 수 있는 폭은 같아요</dt><dd>애프터마켓에서도 전날 종가를 기준으로 위아래 30%까지만 움직여요. 낮에 이미 오른 만큼은 남은 폭에서 빠져요.</dd></div>
              <div><dt>저녁 가격은 종가가 아니에요</dt><dd>뉴스와 증권사 앱이 말하는 종가는 정규장이 끝날 때 정해진 가격이에요. 저녁에 본 가격과 다를 수 있어요.</dd></div>
            </dl>
          </section>

          <Offer title="내가 고른 종목은 오늘 어땠을까요?" ask="애프터마켓에서 오른 주식은 다음 날 아침에도 오른 가격으로 시작해요?" />
          <Questions items={KR_HOURS_QUESTIONS} />
          <Sources items={KR_HOURS_SOURCES} checkedOn="2026년 12월 27일" />
        </article>
        <OtherCalendars current={PATH} />
      </div>
    </PublicPage>
  );
}

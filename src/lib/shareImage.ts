import { KRX_SESSIONS, NXT_SESSIONS, krSessionTime } from '@/config/krTradingHours';
import { WORD_LINKS } from '@/config/siteLinks';
import { US_SESSIONS, US_SHIFT, usSessionTime } from '@/config/usTradingHours';
import { RELEASE_SLUGS, type ReleaseSlug } from '@/lib/publicCalendar';
import { RELEASE_COPY } from '@/lib/publicCalendarCopy';
import { loadReleaseDates, loadYearPage } from '@/lib/publicCalendarData';
import { closureDays } from '@/lib/publicClosures';
import { priceText, sharesText } from '@/lib/calculators/amounts';
import { AVERAGE_EXAMPLE } from '@/lib/calculators/average';
import { AVERAGE_PATH, HUB_PATH, RETURN_PATH } from '@/lib/calculators/copy';
import { RETURN_EXAMPLE } from '@/lib/calculators/returns';
import type { Piece } from '@/lib/newYear/cake';
import { NEW_YEAR_PATH, NEW_YEAR_TITLE } from '@/lib/newYear/copy';
import { wordPage } from '@/lib/words';
import { dayOf, kstDate, type KstDate } from '@/utils/kstDate';

/** 링크를 보냈을 때 대화창에 보이는 그림의 내용. 그리는 곳은 ShareCard.tsx, 주소는 /share-image/…. */
export interface ShareCell { main: string; sub?: string }
export type ShareImage =
  | { kind: 'word'; name: string; summary: string }
  | { kind: 'grid'; title: string; note: string; columns: 2 | 3 | 4; cells: ShareCell[] }
  | { kind: 'times'; title: string; note: string; rows: { label: string; time: string }[] }
  | { kind: 'question'; title: string; note: string; facts: string; question: string }
  | { kind: 'cake'; title: string; note: string; pieces: Pick<Piece, 'pct' | 'rice'>[] };

const dayCell = (day: KstDate): ShareCell => ({ main: `${day.month}월 ${day.day}일`, sub: day.weekday });

async function release(slug: ReleaseSlug): Promise<ShareImage> {
  const { year, rows } = await loadReleaseDates(slug);
  // 해가 바뀌기 전에 붙는 지난해 일정은 뺀다. 그림은 고른 해의 달력이다.
  const inYear = rows.filter(row => kstDate(row.at).year === year), times = [...new Set(inYear.map(row => row.time))];
  return {
    kind: 'grid', columns: 4, title: `${year}년 ${RELEASE_COPY[slug].heading}`,
    note: slug === 'bok' ? '그날 오전에 나와요' : `한국 시간 ${times.join(' 또는 ')}`,
    cells: inYear.map(row => dayCell(kstDate(row.at))),
  };
}

async function holidays(market: 'KR' | 'US'): Promise<ShareImage> {
  const { year, days } = closureDays(market, Date.now());
  return {
    kind: 'grid', columns: 4, title: `${year}년 ${market === 'KR' ? '한국' : '미국'} 주식 휴장일`,
    note: market === 'KR' ? `평일에 쉬는 ${days.length}일` : `미국 날짜로 쉬는 ${days.length}일`,
    cells: days.map(date => dayCell(dayOf(date))),
  };
}

async function calendar(): Promise<ShareImage> {
  const { year, topics } = await loadYearPage();
  const count = (slug: ReleaseSlug) => topics[slug].filter(item => kstDate(item.at).year === year).length;
  return {
    kind: 'grid', columns: 2, title: `${year}년 주식 일정`, note: '한국 시간으로 모았어요',
    cells: [
      ...RELEASE_SLUGS.map(slug => ({ main: RELEASE_COPY[slug].name, sub: `${count(slug)}번` })),
      { main: '한국 휴장일', sub: `${closureDays('KR', Date.now()).days.length}일` },
    ],
  };
}

const main = (sessions: { from: number; to: number; main?: boolean }[]) => sessions.find(session => session.main)!;

/** 계산기는 답 대신 물음을 보여 준다. 숫자는 화면을 열었을 때 적혀 있는 예시와 같다. */
function calculator(path: string): ShareImage | null {
  const price = (value: number) => priceText(value, 'krw'), note = '숫자만 적으면 바로 계산해요', average = AVERAGE_EXAMPLE.krw, gain = RETURN_EXAMPLE.krw;
  if (path === AVERAGE_PATH) {
    return {
      kind: 'question', title: '물타기 계산기', note, question: '평균은 얼마일까요?',
      facts: `${price(average.bought)}에 ${sharesText(average.owned)}, ${price(average.price)}에 ${sharesText(average.more)} 더 사면`,
    };
  }
  if (path === RETURN_PATH) return { kind: 'question', title: '주식 수익률 계산기', note, question: '몇 퍼센트일까요?', facts: `${price(gain.bought)}에 산 주식이 지금 ${price(gain.price)}` };
  return path === HUB_PATH ? { kind: 'question', title: '주식 계산기', note, question: '내 주식은 지금 몇 %?', facts: '더 사면 평단가는 얼마일까요?' } : null;
}

export async function shareImage(path: string): Promise<ShareImage | null> {
  const [area, slug] = path.split('/').filter(Boolean);
  if (area === 'words') {
    if (!slug) {
      return {
        kind: 'grid', columns: 3, title: '주식 용어 사전', note: '어려운 말을 쉬운 말로',
        cells: WORD_LINKS.filter(link => link.href !== '/words').map(link => ({ main: wordPage(link.href.slice('/words/'.length))!.name })),
      };
    }
    const word = wordPage(slug);
    return word ? { kind: 'word', name: word.name, summary: word.summary } : null;
  }
  if (area === 'calculators') return calculator(path);
  if (path === NEW_YEAR_PATH) return { kind: 'cake', title: NEW_YEAR_TITLE, note: '내 계좌를 가래떡처럼 썰어 봐요', pieces: [45, 30, 25].map((pct, rice) => ({ pct, rice })) };
  if (area !== 'calendar') return null;
  if (!slug) return calendar();
  const releaseSlug = RELEASE_SLUGS.find(name => name === slug);
  if (releaseSlug) return release(releaseSlug);
  if (slug === 'kr-holidays') return holidays('KR');
  if (slug === 'us-holidays') return holidays('US');
  if (slug === 'kr-hours') {
    return {
      kind: 'times', title: '한국 주식 거래시간', note: '넥스트레이드는 정해 둔 종목만 거래돼요',
      rows: [
        { label: '정규장', time: krSessionTime(main(KRX_SESSIONS)) },
        { label: '애프터마켓', time: krSessionTime(KRX_SESSIONS.at(-1)!) },
        { label: '넥스트레이드 프리마켓', time: krSessionTime(NXT_SESSIONS[0]) },
      ],
    };
  }
  if (slug === 'us-hours') {
    return {
      kind: 'times', title: '미국 주식 거래시간', note: '한국 시간으로 본 정규장',
      rows: [
        { label: '겨울', time: usSessionTime(main(US_SESSIONS), US_SHIFT.winter) },
        { label: '서머타임', time: usSessionTime(main(US_SESSIONS), US_SHIFT.summer) },
      ],
    };
  }
  return null;
}

/** 그림에 들어가는 글자 전부. 글꼴 파일에 빠진 글자가 없는지 시험에서 본다. */
export const shareImageText = (image: ShareImage): string => image.kind === 'word' ? image.name + image.summary
  : image.kind === 'grid' ? image.title + image.note + image.cells.map(cell => cell.main + (cell.sub ?? '')).join('')
    : image.kind === 'question' ? image.title + image.note + image.facts + image.question
    : image.kind === 'cake' ? image.title + image.note + image.pieces.map(piece => `${piece.pct}%`).join('')
      : image.title + image.note + image.rows.map(row => row.label + row.time).join('');

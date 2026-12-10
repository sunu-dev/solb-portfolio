/**
 * 미국 주요 경제지표 발표 캘린더 — 정적 config SSOT.
 *
 * 왜 정적인가: 이 일정들은 기관이 연간 캘린더로 1년 전에 공개하며 거의 변하지 않는다.
 * 크롤링(BLS는 봇 차단)보다 연 1회 손 갱신이 안정적이다 — `marketHolidays.ts`와 같은 패턴.
 *
 * 출처 (2026-08-19 확인):
 *  - FOMC: federalreserve.gov/monetarypolicy/fomccalendars.htm (직접 확인, 결정 발표 14:00 ET)
 *  - CPI·고용보고서: BLS 공개 일정 (08:30 ET)
 *  - BOJ 금정위: boj.or.jp/en/mopo/mpmsche_minu (직접 확인). 결정은 회의 이틀째 정오 전후로
 *    **시각이 고정돼 있지 않다** — 12:00 JST(03:00Z)를 기준으로 두되, 시각 정밀도를 주장하지 않는다.
 *
 * 시각은 **UTC ISO**로 저장한다 — 미 동부는 서머타임(2026년은 11/1 종료)이 있어
 * "08:30 ET"를 그대로 저장하면 KST 환산이 애매해진다. UTC 고정이면 표시가 기계적이다.
 *
 * ⚠️ 연 1회 갱신 의무: 연도가 바뀌어 미래 일정이 비면 nextEconRelease()가 null을 돌려주고
 * UI는 발표 예고 줄을 숨긴다 — 낡은 일정을 보여주는 것보다 안 보여주는 게 낫다.
 */

export type EconReleaseId = 'fomc' | 'us-cpi' | 'us-jobs' | 'boj';

export interface EconRelease {
  id: EconReleaseId;
  /** 화면 라벨 */
  label: string;
  /** 발표 시각 (UTC ISO) */
  at: string;
  /**
   * 공표 시각이 사전 고지되는가.
   * false면 화면에 시각을 찍지 않는다 — BOJ는 공표 시각을 미리 알리지 않고,
   * 발표가 늦어지는 것 자체가 시장에서 의미를 갖는다. 주석으로 '정밀도를 주장하지 않는다'고
   * 적어도 사용자에게는 전달되지 않으므로 렌더 결과로 방어한다 (2026-08-20 재감사).
   */
  timeKnown: boolean;
}

/**
 * 배지용 축약 라벨 — 좁은 폭(320px)에서 전체 라벨은 카드를 넘친다.
 * '미국 FOMC 금리 결정'(≈207px)이 최장 케이스라 축약이 필요하다 (2026-08-19 재감사).
 */
export const ECON_SHORT_LABEL: Record<EconReleaseId, string> = {
  fomc: 'FOMC',
  'us-cpi': '미국 CPI',
  'us-jobs': '미국 고용',
  boj: '일본 금정위',
};

// 2026년 잔여 일정 (과거분은 '다음 발표' 계산에 불필요해 미등재)
export const ECON_RELEASES: EconRelease[] = [
  // 고용보고서(실업률) — 08:30 ET (EDT=12:30Z, EST=13:30Z)
  { id: 'us-jobs', label: '미국 고용보고서', at: '2026-09-04T12:30:00Z', timeKnown: true },
  { id: 'us-jobs', label: '미국 고용보고서', at: '2026-10-02T12:30:00Z', timeKnown: true },
  { id: 'us-jobs', label: '미국 고용보고서', at: '2026-11-06T13:30:00Z', timeKnown: true },
  { id: 'us-jobs', label: '미국 고용보고서', at: '2026-12-04T13:30:00Z', timeKnown: true },
  // CPI — 08:30 ET
  { id: 'us-cpi', label: '미국 CPI', at: '2026-09-11T12:30:00Z', timeKnown: true },
  { id: 'us-cpi', label: '미국 CPI', at: '2026-10-14T12:30:00Z', timeKnown: true },
  { id: 'us-cpi', label: '미국 CPI', at: '2026-11-10T13:30:00Z', timeKnown: true },
  { id: 'us-cpi', label: '미국 CPI', at: '2026-12-10T13:30:00Z', timeKnown: true },
  // FOMC 금리 결정 — 회의 이틀째 14:00 ET (EDT=18:00Z, EST=19:00Z)
  { id: 'fomc', label: '미국 FOMC 금리 결정', at: '2026-09-16T18:00:00Z', timeKnown: true },
  { id: 'fomc', label: '미국 FOMC 금리 결정', at: '2026-10-28T18:00:00Z', timeKnown: true },
  { id: 'fomc', label: '미국 FOMC 금리 결정', at: '2026-12-09T19:00:00Z', timeKnown: true },
  // BOJ 금융정책결정회의 — 회의 이틀째 (JST 정오 전후, 03:00Z 기준)
  { id: 'boj', label: '일본은행 금정위', at: '2026-09-18T03:00:00Z', timeKnown: false },
  { id: 'boj', label: '일본은행 금정위', at: '2026-10-30T03:00:00Z', timeKnown: false },
  { id: 'boj', label: '일본은행 금정위', at: '2026-12-18T03:00:00Z', timeKnown: false },
];

const SCHEDULE_IDS: Partial<Record<string, EconReleaseId>> = { fomc: 'fomc', cpi: 'us-cpi', jobs: 'us-jobs' };
const SCHEDULE_LABELS: Record<EconReleaseId, string> = { fomc: '미국 FOMC 금리 결정', 'us-cpi': '미국 CPI', 'us-jobs': '미국 고용보고서', boj: '일본은행 금정위' };

/**
 * The reviewed economic schedule (snapshot + official Fed/BLS calendars, the same list as the 경제 일정 page) as releases.
 * The static list above ended at 2026-12, so after the December FOMC the assistant answered that no next meeting
 * was scheduled (2026-12-11). BOJ is not in that schedule and keeps the static entries.
 */
export function releasesFromSchedule(events: readonly { kind: string; at: string; timeKnown: boolean }[]): EconRelease[] {
  const fromSchedule = events.flatMap(event => {
    const id = SCHEDULE_IDS[event.kind];
    return id && Number.isFinite(Date.parse(event.at)) ? [{ id, label: SCHEDULE_LABELS[id], at: new Date(event.at).toISOString(), timeKnown: event.timeKnown }] : [];
  });
  const covered = new Set(fromSchedule.map(r => r.id));
  return [...fromSchedule, ...ECON_RELEASES.filter(r => !covered.has(r.id))];
}

/** 다음 발표 1건. 미래 일정이 없으면 null — 호출부는 줄 자체를 숨긴다. */
export function nextEconRelease(now: Date, releases: readonly EconRelease[] = ECON_RELEASES): EconRelease | null {
  const upcoming = releases
    .filter(r => new Date(r.at).getTime() > now.getTime())
    .sort((a, b) => a.at.localeCompare(b.at));
  return upcoming[0] ?? null;
}

const KST_FMT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'numeric', day: 'numeric', weekday: 'short',
  hour: '2-digit', minute: '2-digit', hour12: false,
});

/**
 * "9.11(금) 21:30" 형태의 KST 표기.
 * `timeKnown: false`면 시각을 생략해 "9.18(금)"만 돌려준다 — 없는 정밀도를 만들지 않는다.
 */
export function formatReleaseKst(release: EconRelease): string {
  const parts = KST_FMT.formatToParts(new Date(release.at));
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  const date = `${get('month')}.${get('day')}(${get('weekday')})`;
  return release.timeKnown ? `${date} ${get('hour')}:${get('minute')}` : date;
}

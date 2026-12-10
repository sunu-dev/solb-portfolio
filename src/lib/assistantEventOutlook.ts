import { ECON_RELEASES, formatReleaseKst, type EconRelease, type EconReleaseId } from '@/config/econCalendar';

/**
 * "오늘 FOMC 결과가 어떨 것 같아?" asks about a scheduled release. The app's own calendar knows when it is,
 * so the answer leads with that instead of one vague sentence (2026-12-09 user report).
 */
const EVENT_WORDS: Record<EconReleaseId, RegExp> = {
  fomc: /fomc|연준|연방공개시장위원회|파월|미국\s*(?:기준\s*)?금리\s*(?:결정|발표|회의)/i,
  'us-cpi': /\bcpi\b|소비자\s*물가|물가\s*지수/i,
  'us-jobs': /고용\s*(?:보고서|지표|발표)|비농업|실업률/,
  boj: /일본은행|\bboj\b|일본\s*(?:기준\s*)?금리/i,
};
const ASKS_ABOUT_RESULT = /어떨|어떻게\s*(?:될|나올|나오|봐|보)|전망|예상|결과|언제|나올까|될까|발표/;
const WHAT_IT_DECIDES: Record<EconReleaseId, string> = {
  fomc: '미국 중앙은행(연준)이 기준금리를 올릴지, 내릴지, 그대로 둘지 정하는 회의',
  'us-cpi': '미국 소비자들이 사는 물건과 서비스 값이 얼마나 올랐는지 보여주는 물가 지표',
  'us-jobs': '미국에서 일자리가 얼마나 늘었는지와 실업률을 보여주는 고용 지표',
  boj: '일본 중앙은행이 기준금리를 정하는 회의',
};
const AFTER_RELEASE: Record<EconReleaseId, string> = {
  fomc: '위원들이 앞으로의 금리 수준을 점으로 찍은 표(점도표)와 의장 기자회견에서 다음 결정에 대한 말',
  'us-cpi': '변동이 큰 식료품·에너지를 뺀 근원 물가가 어떻게 나왔는지',
  'us-jobs': '임금이 얼마나 올랐는지',
  boj: '총재 기자회견에서 다음 결정에 대한 말',
};

export interface EventOutlook { id: EconReleaseId; label: string; decides: string; after: string; next?: string; nextIsPast: boolean; last?: string }

/** Whether the question is about a scheduled release, so the route loads the current schedule only when needed. */
export function asksAboutScheduledRelease(text: string): boolean {
  return ASKS_ABOUT_RESULT.test(text) && Object.values(EVENT_WORDS).some(words => words.test(text));
}

/** `releases` should come from the reviewed schedule (releasesFromSchedule); the static list is only a fallback. */
export function assistantEventOutlook(text: string, now: Date = new Date(), releases: readonly EconRelease[] = ECON_RELEASES): EventOutlook | undefined {
  const id = (Object.keys(EVENT_WORDS) as EconReleaseId[]).find(key => EVENT_WORDS[key].test(text));
  if (!id || !ASKS_ABOUT_RESULT.test(text)) return undefined;
  const same = releases.filter(release => release.id === id).sort((a, b) => a.at.localeCompare(b.at));
  // A release announced within the last 12 hours is still "today's" result the reader is asking about.
  const recentCutoff = now.getTime() - 12 * 3600000;
  const next: EconRelease | undefined = same.find(release => Date.parse(release.at) > recentCutoff);
  const last = [...same].reverse().find(release => Date.parse(release.at) <= recentCutoff);
  return {
    id, label: next?.label ?? last?.label ?? id, decides: WHAT_IT_DECIDES[id], after: AFTER_RELEASE[id],
    next: next ? `${formatReleaseKst(next)} 한국 시간` : undefined,
    nextIsPast: !!next && Date.parse(next.at) <= now.getTime(),
    last: last ? `${formatReleaseKst(last)} 한국 시간` : undefined,
  };
}

export function eventOutlookPrompt(event: EventOutlook, subject?: string) {
  const target = subject ? `${subject}` : '주식시장';
  return `[예정된 경제 발표 — 앱 일정표에서 확인한 사실]
${JSON.stringify({ 발표: event.label, 무엇: event.decides, 발표시각: event.next ?? '앱 일정표에 다음 일정 없음', 이미발표됨: event.nextIsPast, 직전발표: event.last })}
이 질문은 이 발표의 결과를 묻고 있어요. 다음 순서로, 한 문장에 한 가지씩 답하세요.
1) 첫 문장: 무엇을 정하거나 발표하는 자리인지와 한국 시간 발표 시각. ${event.nextIsPast ? '이미 발표 시각이 지났으니, 결과는 제공된 기사에 있을 때만 출처를 밝혀 전하고 없으면 결과를 아직 확인하지 못했다고 한 문장으로 말해요.' : '아직 발표 전이에요.'}
2) 결과는 발표 전에는 아무도 확정할 수 없다는 점을 한 문장으로만 밝혀요. 어느 쪽으로 정해질지 짐작하거나 한쪽으로 기울여 쓰지 마세요.
3) 결과 갈래별로(예: 올리면·그대로 두면·내리면) ${target}에 어떤 경로로 이어질 수 있는지 조건문으로 짧게 설명해요. 회사 사업 자료가 있으면 그 사업과 이어서(예: 빌린 돈의 이자 부담, 고객 회사의 투자) 설명해요.
4) 발표 뒤 함께 보면 좋은 것: ${event.after}.
시장 예상: 제공된 기사에 이 발표에 대한 시장 예상이 보도돼 있으면 2)번 다음에 한 문장으로만 전해요. 반드시 매체 이름을 밝히고 '~는 시장에서 …을 예상한다고 전했어요'처럼 보도를 옮기는 형태로 써요. 확률이나 숫자는 기사에 적힌 그대로만 쓰고, 기사에 없는 예상이나 주비의 판단을 더하지 마세요. 그런 기사가 없으면 시장 예상은 말하지 마세요.
매매 시점이나 행동을 권하지 마세요. '결과가 나온 뒤 회사 소식과 함께 보세요' 같은 막연한 말로 끝내지 마세요.`;
}

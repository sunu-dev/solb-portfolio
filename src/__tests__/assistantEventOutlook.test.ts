import { expect, it } from 'vitest';
import { assistantEventOutlook, asksAboutScheduledRelease, eventOutlookPrompt } from '@/lib/assistantEventOutlook';
import { nextEconRelease, releasesFromSchedule } from '@/config/econCalendar';
import schedule from '@/data/economic-schedule.json';

// 2026-12-09 user report: "오늘 fomc 는 결과가 어떨거같아?" got one vague sentence although the app's
// calendar has the decision at 12.10 04:00 KST.
const evening = new Date('2026-12-09T09:54:00Z'); // 18:54 KST

it('finds the scheduled release and its Korean time for outlook questions', () => {
  const event = assistantEventOutlook('오늘 fomc 는 결과가 어떨거같아?', evening)!;
  expect(event.id).toBe('fomc');
  expect(event.next).toMatch(/12\.10\(목\) 04:00 한국 시간/);
  expect(event.nextIsPast).toBe(false);
  expect(assistantEventOutlook('이번 CPI 어떻게 나올까?', evening)?.id).toBe('us-cpi');
});

it('ignores questions that are not about a scheduled release result', () => {
  expect(assistantEventOutlook('FOMC가 뭐야', evening)).toBeUndefined();
  expect(assistantEventOutlook('마이크론 왜 떨어졌어?', evening)).toBeUndefined();
});

it('treats a release from the last 12 hours as today\'s result', () => {
  const after = new Date('2026-12-09T22:00:00Z'); // 3 hours after the decision
  const event = assistantEventOutlook('FOMC 결과 어떻게 나왔어?', after)!;
  expect(event.nextIsPast).toBe(true);
  expect(eventOutlookPrompt(event, '마이크론')).toContain('이미 발표 시각이 지났으니');
});

it('asks for scenarios without predicting the result', () => {
  const prompt = eventOutlookPrompt(assistantEventOutlook('오늘 fomc 는 결과가 어떨거같아?', evening)!, '마이크론');
  expect(prompt).toContain('어느 쪽으로 정해질지 짐작하거나 한쪽으로 기울여 쓰지 마세요');
  expect(prompt).toContain('마이크론에 어떤 경로로');
  // Reported market expectations only with the outlet named (user decision 2026-12-09).
  expect(prompt).toContain('반드시 매체 이름을 밝히고');
  expect(prompt).toContain('그런 기사가 없으면 시장 예상은 말하지 마세요');
});

// 2026-12-11: the static list ended with the December meeting, so "FOMC 언제야?" had no next date.
it('reads the next meeting from the reviewed schedule after the static list ends', () => {
  const after = new Date('2026-12-11T03:00:00Z');
  const releases = releasesFromSchedule(schedule.events);
  expect(asksAboutScheduledRelease('다음 FOMC 언제야?')).toBe(true);
  const event = assistantEventOutlook('다음 FOMC 언제 발표해?', after, releases)!;
  expect(event.next).toMatch(/1\.28\(목\) 04:00 한국 시간/);
  expect(event.last).toMatch(/12\.10\(목\) 04:00/);
  expect(assistantEventOutlook('다음 FOMC 언제 발표해?', after)!.next).toBeUndefined();
  // The 2027 jobs report (Jan 8) comes before the January meeting.
  expect(nextEconRelease(new Date('2026-12-19T00:00:00Z'), releases)?.id).toBe('us-jobs');
  expect(nextEconRelease(new Date('2026-12-19T00:00:00Z'), releases.filter(r => r.id === 'fomc'))?.id).toBe('fomc');
  // BOJ is not in the reviewed schedule and keeps the static entries.
  expect(releases.some(r => r.id === 'boj')).toBe(true);
});

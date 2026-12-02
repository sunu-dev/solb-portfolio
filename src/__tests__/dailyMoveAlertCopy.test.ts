import { describe, expect, it } from 'vitest';
import { checkAllAlerts } from '@/utils/alertsEngine';
import { GLOSSARY as ALERT_GLOSSARY } from '@/utils/alertGlossary';
import { FORBIDDEN_PHRASES, validateAlertMessage } from '@/utils/alertCompliance';

const quote = (c: number, dp: number) => ({ c, d: c * dp / 100, dp, h: c, l: c, o: c, pc: c / (1 + dp / 100), t: 0 });
const alertsFor = (dp: number) => checkAllAlerts(
  { investing: [{ symbol: '005930.KS', name: '삼성전자', shares: 10, avgCost: 70_000, targetReturn: 0 }], watching: [], sold: [] },
  { '005930.KS': quote(70_000, dp) }, {}, {},
);

describe('하루 급등락 알림 문구', () => {
  it('급락 알림은 사실과 이유 확인까지만 말하고 손절·매도 같은 행동을 지시하지 않는다', () => {
    const plunge = alertsFor(-6.2).find(alert => alert.id.endsWith('daily-plunge'));
    expect(plunge?.message).toBe('삼성전자 -6.2% 급락');
    expect(plunge?.detail).toBe('오늘 삼성전자가 큰 폭으로 하락했어요. 이유를 확인해보세요.');
    expect(plunge?.detail).not.toMatch(/손절|매도|팔|점검하세요|정리/);
    expect(validateAlertMessage(plunge!.message, plunge!.detail)).toEqual([]);
  });

  it('예전 문구는 컴플라이언스 검사에서 걸린다', () => {
    expect(FORBIDDEN_PHRASES).toContain('손절 라인을 점검');
    expect(validateAlertMessage('삼성전자 -6.2% 급락', '오늘 삼성전자가 큰 폭으로 하락했어요. 손절 라인을 점검하세요.'))
      .toEqual([expect.objectContaining({ phrase: '손절 라인을 점검', field: 'detail' })]);
  });

  it('급등과 급락이 같은 결로 말하고 용어 설명이 실제 기준(5% 초과)과 맞는다', () => {
    const surge = alertsFor(6.2).find(alert => alert.id.endsWith('daily-surge'));
    expect(surge?.detail).toBe('오늘 삼성전자가 큰 폭으로 상승했어요. 이유를 확인해보세요.');
    expect(ALERT_GLOSSARY['daily-plunge'].detail).toContain('5% 넘게 내렸어요');
    expect(ALERT_GLOSSARY['daily-surge'].detail).toContain('5% 넘게 올랐어요');
    expect(alertsFor(-5).some(alert => alert.id.endsWith('daily-plunge'))).toBe(false);
  });
});

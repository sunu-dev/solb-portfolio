import { expect, it } from 'vitest';
import { alertsToNotify } from '@/utils/localNotifications';

const alert = (id: string, category: 'price' | 'market', severity = 1) => ({ id, category, severity });

// 2026-12-09 audit: in-app OS notifications ignored the 알림 설정 that server push respects.
it('shows only urgent, undismissed, unseen alerts that the settings allow', () => {
  const alerts = [alert('a', 'price'), alert('b', 'market'), alert('c', 'market', 3), alert('d', 'market'), alert('e', 'market')];
  const shown = alertsToNotify(alerts, ['d'], new Set(['e']), category => category !== 'price');
  expect(shown.map(item => item.id)).toEqual(['b']);
});

it('shows nothing during quiet hours or when every category is off', () => {
  expect(alertsToNotify([alert('a', 'price'), alert('b', 'market')], [], new Set(), () => false)).toEqual([]);
});

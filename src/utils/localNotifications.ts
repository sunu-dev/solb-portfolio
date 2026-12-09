import type { AlertCategory } from '@/config/alertPolicy';

type NotifiableAlert = { id: string; severity: number; category: AlertCategory };

/** Urgent alerts not yet shown in this tab session and allowed by the user's 알림 설정 (category and quiet hours). */
export function alertsToNotify<T extends NotifiableAlert>(alerts: T[], dismissed: string[], notified: Set<string>, allowed: (category: AlertCategory) => boolean): T[] {
  return alerts.filter(a => a.severity <= 2 && !dismissed.includes(a.id) && !notified.has(a.id) && allowed(a.category));
}

import { privateNotificationsPaused, PRIVATE_NOTIFICATION_PAUSE_REASON } from '@/lib/privateNotificationPause';
import { NextResponse } from 'next/server';
import { requireServiceClient } from '@/lib/supabaseServer';
import { defineRoute } from '@/lib/apiRoute';
import webpush from 'web-push';
import type { PortfolioStocks } from '@/config/constants';
import {
  getSnapshotKrwTotals,
  isCanonicalKrwSnapshot,
  sameSnapshotScope,
  type DailySnapshot,
} from '@/utils/dailySnapshot';
import { sendEmail } from '@/utils/email';
import { groupDevicesByUser, sendToDevices } from '@/lib/pushDevices';
import { loadAlertPrefsForUsers } from '@/lib/notificationPreferencesServer';
import { isAlertCategoryAllowed } from '@/utils/alertPrefs';
import { openPortfolioRows } from '@/lib/portfolioSeal';

/**
 * Monthly Chapter D-3 Reminder cron — Phase 6.
 *
 * 동작:
 * - 매일 KST 8pm (= UTC 11:00) 실행
 * - 월말 D-3 (= 남은 일수 3일) 인 날만 푸시 발송
 * - 본문: 챕터 곧 마감 + 이번 달 누적 손익% + 회고 CTA
 * - 클릭 → 앱 열림 → MonthlyChapter 카드/Wrapped 모달로 유도
 *
 * 등록: vercel.json crons에 "schedule": "0 11 * * *"
 *
 * 인프라 의존:
 * - SUPABASE_SERVICE_KEY: Service role
 * - VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY: Web Push
 * - CRON_SECRET: Vercel Cron 인증
 */

export const runtime = 'nodejs';
export const maxDuration = 60;

// 키 해석은 `@/lib/supabaseServer` 한 곳이 SSOT다.
// 예전엔 여기서 `SUPABASE_SERVICE_KEY` **단독**으로 읽었다 — 비-cron 라우트는 전부
// `SUPABASE_SERVICE_ROLE_KEY || SUPABASE_SERVICE_KEY` 폴백을 갖고 있었기 때문에,
// 새 이름만 설정한 환경에서 **웹은 멀쩡하고 cron만 죽는** 부분 장애가 났다
// (알림·이메일 미발송은 사용자가 신고하기 전엔 드러나지 않는다).
function getAdmin() {
  return requireServiceClient();
}

function initWebPush() {
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL || 'mailto:admin@solb.kr',
    process.env.VAPID_PUBLIC_KEY || '',
    process.env.VAPID_PRIVATE_KEY || '',
  );
}

/**
 * KST 기준 D-카운트다운. cron이 UTC로 돌아가도 한국 사용자 기준 날짜로 판정.
 */
function computeKstDaysRemaining(): { dayOfMonth: number; lastDay: number; daysRemaining: number; monthLabel: string } {
  const now = new Date();
  // KST = UTC+9
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const dayOfMonth = kst.getUTCDate();
  const lastDay = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() + 1, 0)).getUTCDate();
  const monthLabel = `${kst.getUTCMonth() + 1}월`;
  return { dayOfMonth, lastDay, daysRemaining: lastDay - dayOfMonth, monthLabel };
}

interface ChapterBrief {
  totalPctReturn: number;
  hasData: boolean;
}

function buildChapterBrief(
  stocks: PortfolioStocks,
  snapshots: DailySnapshot[],
): ChapterBrief {
  // 이번 달 시작 스냅샷 vs 가장 최근 스냅샷 — 누적 수익률
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  monthStart.setHours(0, 0, 0, 0);

  const investing = (stocks.investing || []).filter(s => s.shares > 0 && s.avgCost > 0);
  if (investing.length === 0) return { totalPctReturn: 0, hasData: false };

  if (snapshots.length < 2) return { totalPctReturn: 0, hasData: false };

  const sorted = snapshots
    .filter(isCanonicalKrwSnapshot)
    .sort((a, b) => a.date.localeCompare(b.date));
  const monthSnaps = sorted.filter(s => new Date(s.date).getTime() >= monthStart.getTime());
  if (monthSnaps.length < 2) return { totalPctReturn: 0, hasData: false };

  const latest = monthSnaps[monthSnaps.length - 1];
  // 이번 달 시작 기록 중 최신 기록과 같은 범위(매수가가 빈 보유 포함 여부)로 합친 첫 기록과 비교한다.
  const start = monthSnaps.find(snapshot => sameSnapshotScope(snapshot, latest));
  if (!start || start === latest) return { totalPctReturn: 0, hasData: false };
  const startTotals = getSnapshotKrwTotals(start);
  const latestTotals = getSnapshotKrwTotals(latest);
  if (!startTotals || !latestTotals || startTotals.totalValueKrw <= 0) {
    return { totalPctReturn: 0, hasData: false };
  }

  const pct = (
    (latestTotals.totalValueKrw - startTotals.totalValueKrw)
    / startTotals.totalValueKrw
  ) * 100;
  return { totalPctReturn: pct, hasData: true };
}

function buildPushPayload(brief: ChapterBrief, monthLabel: string, daysRemaining: number): { title: string; body: string } {
  const title = `📖 ${monthLabel} 챕터 D-${daysRemaining}`;
  if (!brief.hasData) {
    return {
      title,
      body: `이번 달 챕터가 곧 마감돼요 — 회고 한 줄 적어보세요`,
    };
  }
  const sign = brief.totalPctReturn >= 0 ? '+' : '';
  const pctStr = `${sign}${brief.totalPctReturn.toFixed(2)}%`;
  return {
    title,
    body: `이번 달 누적 ${pctStr} · 챕터 마감 ${daysRemaining}일 남음`,
  };
}

export const GET = defineRoute({
  name: '/api/cron/monthly-d3-reminder',
  auth: 'cron',
  rateLimit: false,
  handler: async () => {
  if (privateNotificationsPaused()) return NextResponse.json({ ok: true, skipped: PRIVATE_NOTIFICATION_PAUSE_REASON });

  const time = computeKstDaysRemaining();
  // D-3만 발송 (운영 안정성: 월말 D-3 ±0)
  if (time.daysRemaining !== 3) {
    return NextResponse.json({
      ok: true, skipped: true,
      reason: `Not D-3 (today is D-${time.daysRemaining})`,
      day: time.dayOfMonth, lastDay: time.lastDay,
    });
  }

  initWebPush();
  const db = getAdmin();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://solb-portfolio.vercel.app';

  const stats = { totalUsers: 0, sent: 0, emailed: 0, skipped: 0, skippedByPrefs: 0, errors: [] as string[] };

  try {
    // 푸시 + 이메일 구독자 합집합
    const { data: subs, error: subsError } = await db
      .from('push_subscriptions')
      .select('user_id, endpoint, subscription, created_at');
    if (subsError || !Array.isArray(subs)) {
      // 읽기 실패를 '구독자 없음'으로 보고하지 않는다 (재감사 #6).
      stats.errors.push('push_subscriptions read failed');
      return NextResponse.json({ ok: false, error: 'push_subscriptions_unavailable', ...stats }, { status: 503 });
    }
    const { data: emailSubs } = await db
      .from('email_subscriptions')
      .select('user_id')
      .eq('monthly_d3_enabled', true);
    const emailUserIds = new Set((emailSubs || []).map(e => e.user_id as string));

    const allUserIds = new Set<string>();
    (subs || []).forEach(s => allUserIds.add(s.user_id as string));
    emailUserIds.forEach(id => allUserIds.add(id));

    if (allUserIds.size === 0) {
      return NextResponse.json({ ok: true, ...stats, note: '구독자 없음' });
    }
    stats.totalUsers = allUserIds.size;

    const userIds = Array.from(allUserIds);
    const { data: portfolioRows, error: portfoliosError } = await db
      .from('user_portfolios')
      .select('user_id, stocks, daily_snapshots, sealed_data')
      .in('user_id', userIds);
    if (portfoliosError || !Array.isArray(portfolioRows)) {
      stats.errors.push('user_portfolios read failed');
      return NextResponse.json({ ok: false, error: 'portfolios_unavailable', ...stats }, { status: 503 });
    }
    // 수량·평단가·일별 합계는 암호문 안에 있다(2026-12-14 A안). 열지 못한 사람은 이번 회고 알림에서 뺀다.
    const { rows: portfolios, failed: sealFailed } = openPortfolioRows(portfolioRows as { user_id: string; stocks: unknown; daily_snapshots: unknown; sealed_data: string | null }[]);
    if (sealFailed.length) stats.errors.push(`${sealFailed.length} sealed portfolios could not be opened`);
    if (!portfolios.length) {
      return NextResponse.json({ ok: true, ...stats, note: '포트폴리오 없음' });
    }

    // 설정 화면의 '정기 알림'·무음 시간대 (재감사 #3). 읽지 못하면 이번 실행은 푸시를 모두 보류한다(이메일 옵트인은 별도).
    // 계정마다 여러 기기(2026-12-03). 기기 전체에 보낸다.
    const devicesByUser = groupDevicesByUser(subs);
    const pushUserIds = [...devicesByUser.keys()];
    const alertPrefs = pushUserIds.length ? await loadAlertPrefsForUsers(db, pushUserIds) : null;
    const pushHeld = alertPrefs !== null && !alertPrefs.ok;
    if (alertPrefs && !alertPrefs.ok) stats.errors.push('notification_preferences read failed — push held');
    const now = new Date();

    // 이메일용 — auth.users에서 email 조회
    let emailMap: Record<string, string> = {};
    if (emailUserIds.size > 0) {
      try {
        const { data: usersList } = await db.auth.admin.listUsers({ perPage: 1000 });
        emailMap = Object.fromEntries(
          (usersList?.users || [])
            .filter(u => emailUserIds.has(u.id) && u.email)
            .map(u => [u.id, u.email as string])
        );
      } catch (e) {
        stats.errors.push(`auth list: ${e instanceof Error ? e.message : 'unknown'}`);
      }
    }


    for (const userId of userIds) {
      const port = portfolios.find(p => p.user_id === userId);
      if (!port) { stats.skipped++; continue; }

      const stocks = port.stocks as PortfolioStocks;
      const snapshots = (Array.isArray(port.daily_snapshots) ? port.daily_snapshots : []) as DailySnapshot[];

      const investing = (stocks.investing || []).filter(s => s.shares > 0 && s.avgCost > 0);
      if (investing.length === 0) { stats.skipped++; continue; }

      const brief = buildChapterBrief(stocks, snapshots);
      const { title, body } = buildPushPayload(brief, time.monthLabel, time.daysRemaining);

      // ─ 푸시
      const devices = devicesByUser.get(userId) ?? [];
      const hasDevice = devices.length > 0;
      const pushAllowed = hasDevice && !!alertPrefs?.ok && isAlertCategoryAllowed(alertPrefs.get(userId), 'digest', now);
      if (hasDevice && alertPrefs?.ok && !pushAllowed) stats.skippedByPrefs++;
      if (hasDevice && pushAllowed) {
        const payload = JSON.stringify({
          title, body,
          url: `${appUrl}/?openWrapped=1`,
          tag: 'solb-chapter-d3',
        });
        if (privateNotificationsPaused()) return NextResponse.json({ ok: true, skipped: PRIVATE_NOTIFICATION_PAUSE_REASON });
        // 만료(404·410) 기기는 sendToDevices가 그 주소의 행만 지운다.
        const delivery = await sendToDevices(db, userId, devices, payload);
        if (delivery.sent > 0) stats.sent++;
        else if (delivery.expired < delivery.devices) {
          stats.errors.push(`push ${userId.slice(0, 8)}: ${delivery.firstErrorMessage || 'unknown'}`);
        }
      }

      // ─ 이메일 (D-3 monthly_d3_enabled 옵트인 + 이메일 알면)
      if (emailUserIds.has(userId) && emailMap[userId]) {
        const emailBody = [
          title, '',
          body, '',
          `회고 작성 가기: ${appUrl}/?openWrapped=1`,
        ].join('\n');
  if (privateNotificationsPaused()) return NextResponse.json({ ok: true, skipped: PRIVATE_NOTIFICATION_PAUSE_REASON });
        const result = await sendEmail({
          to: emailMap[userId],
          subject: title,
          text: emailBody,
          unsubscribe: { userId, kind: 'monthly_d3' },
        });
        if (result.ok) stats.emailed++;
        else stats.errors.push(`email ${userId.slice(0, 8)}: ${result.error}`);
      }
    }

    return NextResponse.json({
      ok: !pushHeld, ranAt: new Date().toISOString(),
      day: time.dayOfMonth, daysRemaining: time.daysRemaining,
      ...(pushHeld ? { error: 'notification_preferences_unavailable' } : {}),
      ...stats,
    }, pushHeld ? { status: 503 } : undefined);
  } catch (e) {
    return NextResponse.json({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      ...stats,
    }, { status: 500 });
  }
},
});

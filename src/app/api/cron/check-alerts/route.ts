import { privateNotificationsPaused, PRIVATE_NOTIFICATION_PAUSE_REASON } from '@/lib/privateNotificationPause';
import { NextRequest, NextResponse } from 'next/server';
import { getServiceClient, requireServiceClient } from '@/lib/supabaseServer';
import webpush from 'web-push';
import { Receiver } from '@upstash/qstash';
import type { PortfolioStocks, StockItem } from '@/config/constants';
import { isPushAllowedForUser, getAlertCategory } from '@/config/alertPolicy';
import { sendCronAlert } from '@/lib/cronAlert';
import { loadAlertPrefsForUsers } from '@/lib/notificationPreferencesServer';
import { earliestDeviceAt, groupDevicesByUser, sendToDevices } from '@/lib/pushDevices';
import { isAlertCategoryAllowed } from '@/utils/alertPrefs';
import { isSingleStockLeverage } from '@/utils/leverageGuard';
import { formatKrw } from '@/utils/koreanNumber';
import {
  getStockCurrency,
  getYahooSymbolCandidates,
} from '@/utils/stockCurrency';
import { fxFromRate, holdingAmounts, priceInRecordCurrency } from '@/utils/mergedHoldings';
import { openPortfolioRows } from '@/lib/portfolioSeal';

// ─── clients (lazy — avoid module-level crash during build) ─────────────────
// 키 해석은 `@/lib/supabaseServer` 한 곳이 SSOT다.
// 예전엔 여기서 `SUPABASE_SERVICE_KEY` **단독**으로 읽었다 — 비-cron 라우트는 전부
// `SUPABASE_SERVICE_ROLE_KEY || SUPABASE_SERVICE_KEY` 폴백을 갖고 있었기 때문에,
// 새 이름만 설정한 환경에서 **웹은 멀쩡하고 cron만 죽는** 부분 장애가 났다
// (알림·이메일 미발송은 사용자가 신고하기 전엔 드러나지 않는다).
function getSupabaseAdmin() {
  return requireServiceClient();
}

function initWebPush() {
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL || 'mailto:admin@solb.kr',
    process.env.VAPID_PUBLIC_KEY || '',
    process.env.VAPID_PRIVATE_KEY || '',
  );
}

// ─── types ──────────────────────────────────────────────────────────────────
interface TriggeredAlert {
  symbol: string;
  alertType: string;
  message: string;
  detail: string;
  emoji: string;
}

// ─── helpers ────────────────────────────────────────────────────────────────
const YAHOO_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

async function fetchPrice(symbol: string): Promise<number | null> {
  for (const candidate of getYahooSymbolCandidates(symbol)) {
    try {
      const res = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(candidate)}?interval=1d&range=1d`,
        {
          headers: { 'User-Agent': YAHOO_UA },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (!res.ok) continue;
      const json = await res.json() as {
        chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
      };
      const price = json.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof price === 'number' && Number.isFinite(price) && price > 0) {
        return price;
      }
    } catch {
      // 접미사 없는 종목은 .KS 실패 뒤 .KQ 후보를 계속 조회한다.
    }
  }
  return null;
}

async function fetchUsdKrw(): Promise<number | null> {
  try {
    const res = await fetch(
      'https://query1.finance.yahoo.com/v8/finance/chart/USDKRW=X?interval=1d&range=1d',
      {
        headers: { 'User-Agent': YAHOO_UA },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) {
      console.error('[cron/check-alerts] USD/KRW fetch !ok — FX-dependent alerts skipped');
      return null;
    }
    const json = await res.json() as {
      chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
    };
    const rate = json.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (typeof rate !== 'number' || rate <= 0) {
      console.error('[cron/check-alerts] USD/KRW invalid rate — FX-dependent alerts skipped');
      return null;
    }
    return rate;
  } catch (e) {
    console.error('[cron/check-alerts] USD/KRW fetch failed — FX-dependent alerts skipped', e);
    return null;
  }
}

function formatNativePrice(stock: StockItem, value: number): string {
  return getStockCurrency(stock.symbol, stock.currency) === 'KRW'
    ? formatKrw(value, { short: false })
    : `$${value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
}

function checkStockAlerts(stock: StockItem, quotePrice: number, usdKrw: number | null, forceLeverage = false): TriggeredAlert[] {
  const alerts: TriggeredAlert[] = [];
  if (stock.avgCost <= 0 || stock.shares <= 0 || quotePrice <= 0) return alerts;

  // 앱과 같은 규칙(holdingAmounts): 시세는 상장 통화, 매입가·목표가·손절가는 기록한 통화다.
  // 원화로 기록한 미국 종목은 실제 환율이 있을 때만 시세를 그 통화로 맞춰 비교한다.
  const fx = fxFromRate(usdKrw);
  const price = priceInRecordCurrency(stock, quotePrice, fx);
  if (price === null) return alerts;
  const isKR = getStockCurrency(stock.symbol, stock.currency) === 'KRW';
  const plPct = ((price - stock.avgCost) / stock.avgCost) * 100;
  const plUSD = (price - stock.avgCost) * stock.shares;
  // 원화 손익은 매수 환율이 있을 때만 — 비어 있으면 현재 환율로 원금을 채우지 않고 원화 수익금 알림을 보류한다.
  const plKRW = holdingAmounts(stock, { c: quotePrice }, fx, 'KRW').pnl;
  const sym = stock.symbol;

  if (stock.targetReturn > 0 && plPct >= stock.targetReturn)
    alerts.push({ symbol: sym, alertType: 'target-return', emoji: '🎉',
      message: `${sym} 목표 수익률 달성!`,
      detail: `수익률 ${plPct.toFixed(1)}% ≥ 목표 ${stock.targetReturn}%` });

  if (!isKR && (stock.targetProfitUSD ?? 0) > 0 && plUSD >= (stock.targetProfitUSD ?? 0))
    alerts.push({ symbol: sym, alertType: 'target-profit-usd', emoji: '💵',
      message: `${sym} 수익금 $${(stock.targetProfitUSD ?? 0).toLocaleString()} 달성!`,
      detail: `현재 수익 $${plUSD.toFixed(0)}` });

  if ((stock.targetProfitKRW ?? 0) > 0
    && plKRW !== null
    && plKRW >= (stock.targetProfitKRW ?? 0))
    alerts.push({ symbol: sym, alertType: 'target-profit-krw', emoji: '💰',
      message: `${sym} 수익금 ${formatKrw(stock.targetProfitKRW ?? 0)} 달성!`,
      detail: `현재 수익 ${formatKrw(plKRW)}` });

  if ((stock.targetSell ?? 0) > 0 && price >= (stock.targetSell ?? 0))
    alerts.push({ symbol: sym, alertType: 'target-sell', emoji: '🎯',
      message: `${sym} 목표가 도달!`,
      detail: `현재가 ${formatNativePrice(stock, price)} ≥ 목표 ${formatNativePrice(stock, stock.targetSell ?? 0)}` });

  if ((stock.stopLoss ?? 0) > 0 && price <= (stock.stopLoss ?? 0))
    alerts.push({ symbol: sym, alertType: 'stoploss-price', emoji: '🚨',
      message: `${sym} 손절가 도달!`,
      detail: `현재가 ${formatNativePrice(stock, price)} ≤ 손절가 ${formatNativePrice(stock, stock.stopLoss ?? 0)}` });

  if ((stock.stopLossPct ?? 0) > 0 && plPct <= -(stock.stopLossPct ?? 0))
    alerts.push({ symbol: sym, alertType: 'stoploss-pct', emoji: '🚨',
      message: `${sym} 손절률 도달!`,
      detail: `손실 ${plPct.toFixed(1)}% ≤ 기준 -${stock.stopLossPct}%` });

  if ((stock.buyBelow ?? 0) > 0 && price <= (stock.buyBelow ?? 0))
    alerts.push({ symbol: sym, alertType: 'buy-zone', emoji: '🛒',
      message: `${sym} 관심 매수가 도달!`,
      detail: `현재가 ${formatNativePrice(stock, price)} ≤ 목표 ${formatNativePrice(stock, stock.buyBelow ?? 0)}` });

  // 단일종목 레버리지/인버스: 매매 방향·신규 매수 유인(target-*·buy-zone) 발송 금지 (§6 자본시장법).
  // 보유 위험 고지(stoploss-*)만 남긴다. 지수 레버리지(TQQQ 등)는 isSingleStockLeverage가 false → 영향 없음.
  // forceLeverage = stock_listings 권위 asset_class 기반 심층 방어(이름 닉네임 누수 차단).
  if (forceLeverage || isSingleStockLeverage(sym, stock.name)) {
    return alerts.filter(a => a.alertType === 'stoploss-price' || a.alertType === 'stoploss-pct');
  }

  return alerts;
}

// ─── dedup + 종목당 24h cap ──────────────────────────────────────────────────
// NOTIFICATION_POLICY §3.1: 같은 종목에 하루 최대 3건만 발송 (알림 피로 차단).
// dedup(같은 alert_type) + symbol daily cap 두 가지를 한 번에 처리.
//
// 2026-12-01 재감사 N2: 발송 기록 조회·저장이 실패하면 같은 푸시가 실행마다 다시 나갔다.
// 이제 기록을 읽지 못하면 보내지 않고(hold), 보내기 전에 기록을 먼저 잡아(reserve) 잡힌 건만 보낸다.
const SYMBOL_DAILY_CAP = 3;

function todayKstDate(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().split('T')[0];
}

type UnsentResult = { ok: true; alerts: TriggeredAlert[] } | { ok: false; error: unknown };

async function filterUnsent(userId: string, alerts: TriggeredAlert[]): Promise<UnsentResult> {
  try {
    // 오늘 보낸 모든 alert_type 조회 (cap 카운트용 — in() 필터 제거)
    const { data, error } = await getSupabaseAdmin()
      .from('sent_alerts')
      .select('symbol, alert_type')
      .eq('user_id', userId)
      .eq('sent_date', todayKstDate());
    if (error || !Array.isArray(data)) return { ok: false, error: error ?? new Error('sent_alerts: no data') };
    const allSentToday = data as Array<{ symbol: string; alert_type: string }>;
    const sentKeys = new Set(allSentToday.map(r => `${r.symbol}:${r.alert_type}`));
    const symbolCount: Record<string, number> = {};
    for (const r of allSentToday) {
      symbolCount[r.symbol] = (symbolCount[r.symbol] || 0) + 1;
    }

    const result: TriggeredAlert[] = [];
    for (const a of alerts) {
      // 1. 같은 (symbol, alert_type) 중복 → skip
      if (sentKeys.has(`${a.symbol}:${a.alertType}`)) continue;
      // 2. 종목당 일일 cap 도달 → skip
      if ((symbolCount[a.symbol] || 0) >= SYMBOL_DAILY_CAP) continue;
      // 통과 — 이번 alert가 cap에 카운트되도록 미리 증가
      symbolCount[a.symbol] = (symbolCount[a.symbol] || 0) + 1;
      result.push(a);
    }
    return { ok: true, alerts: result };
  } catch (error) { return { ok: false, error }; }
}

/**
 * 보내기 전에 오늘 발송 기록을 잡는다. 실제로 새로 잡힌 건만 돌려준다(겹친 실행이 이미 잡은 건 제외).
 * 기록을 남기지 못하면 ok:false — 이 실행에서는 보내지 않는다.
 */
async function reserveSent(userId: string, alerts: TriggeredAlert[]): Promise<UnsentResult> {
  if (!alerts.length) return { ok: true, alerts: [] };
  try {
    const { data, error } = await getSupabaseAdmin().from('sent_alerts').upsert(
      alerts.map(a => ({ user_id: userId, symbol: a.symbol, alert_type: a.alertType, sent_date: todayKstDate() })),
      { onConflict: 'user_id,symbol,alert_type,sent_date', ignoreDuplicates: true },
    ).select('symbol, alert_type');
    if (error || !Array.isArray(data)) return { ok: false, error: error ?? new Error('sent_alerts reserve: no data') };
    const reserved = new Set((data as Array<{ symbol: string; alert_type: string }>).map(r => `${r.symbol}:${r.alert_type}`));
    return { ok: true, alerts: alerts.filter(a => reserved.has(`${a.symbol}:${a.alertType}`)) };
  } catch (error) { return { ok: false, error }; }
}

/** 일시적인 발송 실패 뒤 잡아 둔 기록을 풀어 다음 실행이 다시 시도하게 한다. 실패해도 그날은 더 보내지 않을 뿐이다. */
async function releaseSent(userId: string, alerts: TriggeredAlert[]) {
  const sentDate = todayKstDate();
  await Promise.allSettled(alerts.map(a => getSupabaseAdmin().from('sent_alerts').delete()
    .eq('user_id', userId).eq('symbol', a.symbol).eq('alert_type', a.alertType).eq('sent_date', sentDate)));
}

/**
 * 푸시 송신 로그 — 컴플라이언스 분쟁 증거 (정책 §4.4).
 * 1년 보관, 1행/송신.
 */
async function logAlertSent(opts: {
  userId: string;
  alerts: TriggeredAlert[];
  status: 'sent' | 'failed' | 'expired_subscription';
  errorMessage?: string;
}) {
  if (!opts.alerts.length) return;
  try {
    const rows = opts.alerts.map(a => ({
      user_id: opts.userId,
      symbol: a.symbol,
      alert_type: a.alertType,
      category: getAlertCategory(a.alertType),
      channel: 'push',
      message: a.message,
      detail: a.detail,
      delivery_status: opts.status,
      error_message: opts.errorMessage || null,
    }));
    const { error } = await getSupabaseAdmin().from('alert_log').insert(rows);
    if (error) {
      // 컴플라이언스 분쟁 증거가 사라지는 사고 — 즉시 운영 가시화
      await sendCronAlert({
        jobName: 'check-alerts',
        stage: 'alert_log-insert',
        error,
        context: { userId: opts.userId, count: rows.length },
      });
    }
  } catch (e) {
    await sendCronAlert({
      jobName: 'check-alerts',
      stage: 'alert_log-insert',
      error: e,
      context: { userId: opts.userId },
    });
  }
}

// ─── main handler ────────────────────────────────────────────────────────────
// Vercel Cron이 GET 메서드를 보내는데 기존엔 POST만 export → 매일 405 → 알림 0건 사고.
// GET은 CRON_SECRET Bearer로만 인증, POST는 QStash 서명 또는 CRON_SECRET fallback.
export async function GET(req: NextRequest) {
  return POST(req);
}

export async function POST(req: NextRequest) {
  const isVercelCronGet = req.method === 'GET';
  // GET 요청은 QStash 분기 우회 — CRON_SECRET Bearer만
  if (!isVercelCronGet && process.env.QSTASH_CURRENT_SIGNING_KEY) {
    const receiver = new Receiver({
      currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
      nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY || '',
    });
    const body = await req.text();
    const signature = req.headers.get('upstash-signature') ?? '';
    const isValid = await receiver.verify({ signature, body }).catch(() => false);
    if (!isValid) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  } else {
    // fallback: CRON_SECRET Bearer 인증 (Vercel Cron GET 또는 QStash 미설정 환경)
    // secret 미설정 시 차단 — 없으면 `Bearer undefined` 헤더가 인증을 통과한다.
    // (형제 cron 5종 morning-brief·cleanup-pii·sync-listings·enrich-warm·chok-followup과 동일 규약)
    const secret = process.env.CRON_SECRET;
    const authHeader = req.headers.get('authorization');
    if (!secret || authHeader !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  if (privateNotificationsPaused()) return NextResponse.json({ ok: true, skipped: PRIVATE_NOTIFICATION_PAUSE_REASON });

  // Supabase 키 판정은 팩토리에 위임한다 — env 이름을 여기서 다시 하드코딩하면
  // `SUPABASE_SERVICE_ROLE_KEY`만 설정된 환경에서 잘못 503을 내며 알림이 무기한 정지한다.
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !getServiceClient()) {
    return NextResponse.json({ error: 'Missing env vars' }, { status: 503 });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://solb-portfolio.vercel.app';

  // 1. 푸시 구독이 있는 유저의 포트폴리오만 조회
  initWebPush();
  const db = getSupabaseAdmin();

  const { data: subs, error: subsError } = await db
    .from('push_subscriptions')
    .select('user_id, endpoint, subscription, created_at');
  if (subsError || !Array.isArray(subs)) {
    // 읽기 실패를 '구독자 0명'으로 보고하지 않는다 (재감사 #6).
    await sendCronAlert({ jobName: 'check-alerts', stage: 'push_subscriptions-read', error: subsError ?? 'no data' });
    return NextResponse.json({ error: 'push_subscriptions_unavailable', sent: 0 }, { status: 503 });
  }

  // 계정마다 여러 기기(2026-12-03). 기기 전체에 보내고, 신규 7일 기준은 가장 먼저 켠 기기 시각이다.
  const devicesByUser = groupDevicesByUser(subs);
  if (!devicesByUser.size) return NextResponse.json({ checked: 0, sent: 0 });

  const userIds = [...devicesByUser.keys()];
  // user_id → 처음 푸시를 켠 시각 (ramp-up 정책 판단용)
  const createdAtMap = Object.fromEntries(
    [...devicesByUser].map(([userId, devices]) => [userId, earliestDeviceAt(devices)])
  );

  const { data: portfolioRows, error: portfoliosError } = await db
    .from('user_portfolios')
    .select('user_id, stocks, sealed_data')
    .in('user_id', userIds);
  if (portfoliosError || !Array.isArray(portfolioRows)) {
    await sendCronAlert({ jobName: 'check-alerts', stage: 'user_portfolios-read', error: portfoliosError ?? 'no data' });
    return NextResponse.json({ error: 'portfolios_unavailable', sent: 0 }, { status: 503 });
  }
  // 수량·평단가는 암호문 안에 있다(2026-12-14 A안). 열지 못한 사람은 이번 실행에서 빼고 알린다.
  const { rows: portfolios, failed: sealFailed } = openPortfolioRows(portfolioRows as { user_id: string; stocks: unknown; sealed_data: string | null }[]);
  if (sealFailed.length) await sendCronAlert({ jobName: 'check-alerts', stage: 'portfolio-open', error: `${sealFailed.length} sealed portfolios could not be opened` });

  if (!portfolios.length) return NextResponse.json({ checked: 0, sent: 0 });

  // 설정 화면에서 끈 알림 종류·무음 시간대 (재감사 #3). 읽지 못하면 이번 실행은 아무것도 보내지 않는다.
  const alertPrefs = await loadAlertPrefsForUsers(db, portfolios.map(row => row.user_id as string));
  if (!alertPrefs.ok) {
    await sendCronAlert({ jobName: 'check-alerts', stage: 'notification_preferences-read', error: alertPrefs.error });
    return NextResponse.json({ error: 'notification_preferences_unavailable', sent: 0 }, { status: 503 });
  }

  // 2. 심볼 수집 + 가격 fetch
  const symbolSet = new Set<string>();
  for (const row of portfolios) {
    const s = row.stocks as PortfolioStocks;
    [...(s.investing || []), ...(s.watching || [])].forEach(st => symbolSet.add(st.symbol));
  }
  const [priceMap, usdKrw, leverageSymbols] = await Promise.all([
    (async () => {
      const m: Record<string, number> = {};
      await Promise.allSettled([...symbolSet].map(async sym => {
        const p = await fetchPrice(sym);
        if (p) m[sym] = p;
      }));
      return m;
    })(),
    fetchUsdKrw(),
    // 심층 방어(§6): 보유 종목명이 한국어 닉네임이라 키워드 탐지(stock.name)를 비껴가도,
    // stock_listings 권위 asset_class로 단일종목 레버리지를 차단한다. 이름 기반 탐지는 1차 방어.
    (async (): Promise<Set<string>> => {
      const set = new Set<string>();
      try {
        const { data } = await db
          .from('stock_listings')
          .select('symbol, asset_class')
          .in('symbol', [...symbolSet]);
        for (const r of (data || []) as Array<{ symbol: string; asset_class: string | null }>) {
          if (r.asset_class === 'leveraged_single' || r.asset_class === 'inverse_single') set.add(r.symbol);
        }
      } catch { /* 테이블 없음/조회 실패 — 이름 기반 1차 방어 유지 */ }
      return set;
    })(),
  ]);

  let totalSent = 0;
  const held: Array<{ stage: string; error: unknown }> = [];

  // 3. 유저별 알림 체크 + 푸시 발송
  for (const row of portfolios) {
    const userId: string = row.user_id;
    const devices = devicesByUser.get(userId);
    if (!devices?.length) continue;

    const s = row.stocks as PortfolioStocks;
    const allStocks = [...(s.investing || []), ...(s.watching || [])];

    const triggered: TriggeredAlert[] = [];
    for (const stock of allStocks) {
      const price = priceMap[stock.symbol];
      if (!price) continue;
      triggered.push(...checkStockAlerts(stock, price, usdKrw, leverageSymbols.has(stock.symbol)));
    }
    if (!triggered.length) continue;

    // 정책 SSOT 필터 — channels에 'push' 포함 + 신규 유저 7일 ramp-up
    // (docs/NOTIFICATION_POLICY.md §2, §3.1 + config/alertPolicy.ts)
    const prefs = alertPrefs.get(userId);
    const now = new Date();
    const pushable = triggered.filter(a =>
      isPushAllowedForUser(a.alertType, createdAtMap[userId])
      && isAlertCategoryAllowed(prefs, getAlertCategory(a.alertType), now)
    );
    if (!pushable.length) continue;

    const candidates = await filterUnsent(userId, pushable);
    if (!candidates.ok) { held.push({ stage: 'sent_alerts-read', error: candidates.error }); continue; }
    if (!candidates.alerts.length) continue;
    const reservation = await reserveSent(userId, candidates.alerts);
    if (!reservation.ok) { held.push({ stage: 'sent_alerts-reserve', error: reservation.error }); continue; }
    const unsent = reservation.alerts;
    if (!unsent.length) continue;

    // 가장 중요한 알림 1개로 푸시 (나머지는 body에 요약)
    const first = unsent[0];
    const payload = JSON.stringify({
      title: `${first.emoji} ${first.message}`,
      body: unsent.length > 1
        ? `${first.detail} 외 ${unsent.length - 1}건`
        : first.detail,
      url: appUrl,
      tag: `solb-${first.alertType}`,
    });

    if (privateNotificationsPaused()) return NextResponse.json({ ok: true, skipped: PRIVATE_NOTIFICATION_PAUSE_REASON });
    const delivery = await sendToDevices(db, userId, devices, payload);
    if (delivery.sent > 0) {
      // 정책 §4.4 — 송신 로그 (컴플라이언스 증거). 기기 하나라도 받았으면 보낸 것으로 기록한다.
      await logAlertSent({ userId, alerts: unsent, status: 'sent' });
      totalSent++;
    } else if (delivery.expired === delivery.devices) {
      // 모든 기기의 구독이 만료(404·410) — 행은 sendToDevices가 지웠다.
      await logAlertSent({ userId, alerts: unsent, status: 'expired_subscription', errorMessage: delivery.firstErrorMessage });
    } else {
      console.error('[cron/check-alerts] push failed:', { code: delivery.firstErrorCode, devices: delivery.devices });
      await releaseSent(userId, unsent);
      await logAlertSent({ userId, alerts: unsent, status: 'failed', errorMessage: delivery.firstErrorMessage });
    }
  }

  if (held.length) {
    // 발송 기록을 확인하거나 남기지 못한 사용자는 이번 실행에서 보내지 않았다 (재감사 N2).
    await sendCronAlert({
      jobName: 'check-alerts', stage: held[0].stage, error: held[0].error, level: 'warn',
      context: { heldUsers: held.length },
    });
  }

  return NextResponse.json({ checked: portfolios.length, sent: totalSent, held: held.length, ts: new Date().toISOString() });
}

import { createCoalescedRead } from './coalescedRead';
import { secondTry } from './secondTry';
import { randomUUID } from 'node:crypto';
import { requireServiceClient } from './supabaseServer';
import { collectMarketWatch, type NewsTrouble } from './marketWatchCollector';
import { noticeHistory, repairStoredWatchEvent } from './marketWatchAnalysis';
import { trackWatchSources } from './watchSourceHealth';
import { sendCronAlert } from './cronAlert';
import { logServerApi } from './serverLogger';
import { buildMarketFlowBriefs } from './marketFlowEngine';
import { mergeWatchEvent, sortWatchEvents, type WatchEvent, type WatchFeed, type WatchRun, type WatchScope } from './marketWatch';

const publicRead = createCoalescedRead<WatchFeed>(30_000);
export async function readMarketWatch(now = Date.now()): Promise<WatchFeed> {
  // Bucket the requested observation time too: historical callers cannot reuse a live feed.
  return structuredClone(await publicRead.read(Math.floor(now / 30_000), () => loadMarketWatch(now)));
}
async function loadMarketWatch(now: number): Promise<WatchFeed> {
  const db = requireServiceClient();
  const [events, runs] = await secondTry(async () => {
    // A stalled storage read once held a request for 67 minutes (2026-12-08); give up and let the route answer 503.
    const signal = AbortSignal.timeout(9_000);
    const rows = await Promise.all([
      db.from('market_watch_events').select('payload').gte('last_observed_at', new Date(now - 30 * 86400000).toISOString()).order('last_observed_at', { ascending: false }).limit(500).abortSignal(signal),
      db.from('market_watch_runs').select('scope,last_run,last_error').abortSignal(signal),
    ]);
    const failed = rows[0].error ?? rows[1].error;
    if (failed) throw new Error(`Market watch storage unavailable: ${failed.message}`);
    return rows;
  }, 3_000, reason => console.error('[market-watch] reading storage again:', reason));
  // Earlier collector versions stored copy with particle errors ('일시 제한를'); fix what is served, not the rows.
  const observed = (events.data ?? []).map(row => repairStoredWatchEvent(row.payload as WatchEvent));
  const observedRuns = (runs.data ?? []).flatMap(row => row.last_run ? [{ ...(row.last_run as WatchRun),
      ...(row.last_error ? { failed: true } : {}),
      warnings: [...((row.last_run as WatchRun).warnings ?? []), ...(row.last_error ? ['최근 갱신을 완료하지 못해 마지막 확인 기록을 보여드려요.'] : [])],
    }] : []);
  // Include quiet observations in the denominator; the display list omits
  // them and would otherwise exaggerate the breadth of market declines.
  const briefs = buildMarketFlowBriefs(observed, observedRuns, now);
  // 요약이 빠진 시장은 그때 저장돼 있던 두 지수의 시각을 남긴다. 12월 27일에 미국 요약이 빠진 까닭을 확인할 길이 없었다.
  for (const [market, ...symbols] of [['kr', '^KS11', '^KQ11'], ['us', '^GSPC', '^IXIC']]) {
    if (briefs.some(brief => brief.market === market)) continue;
    console.warn(`[market-watch] no ${market} summary:`, symbols.map(symbol => `${symbol} ${observed.find(event => event.id === `quote:${symbol}`)?.asOf ?? 'none'}`).join(', '));
  }
  return { events: sortWatchEvents(observed, now), runs: observedRuns, servedAt: new Date(now).toISOString(), briefs };
}

/** 구글이 거절했는지(답 번호) 늦었는지(timeout)를 서버 기록과 api_logs에 남긴다. 다시 물어 받은 것도 적어, 거절된 뒤 곧바로 다시 물으면 되는지 볼 수 있게 한다. */
async function recordNewsTrouble(scope: WatchScope, { searches, failed, recovered }: NewsTrouble) {
  if (failed.length) console[failed.length === searches ? 'error' : 'warn'](`[news] ${scope} ${failed.length} of ${searches} searches failed:`, failed.join(' | '));
  if (recovered.length) console.warn(`[news] ${scope} ${recovered.length} of ${searches} answered when asked again:`, recovered.join(' | '));
  if (failed.length || recovered.length) await logServerApi('cron_news', { scope, searches, why: failed, recovered });
}

/** Scheduled collection only. Public readers never trigger source calls, generation, or writes. */
export async function refreshMarketWatch(scope: WatchScope) {
  const db = requireServiceClient(); const owner = randomUUID();
  const claim = await db.rpc('claim_market_watch', { p_scope: scope, p_owner: owner });
  if (claim.error) throw new Error('Could not claim market watch');
  if (claim.data !== true) return { skipped: true, reason: 'already-running' };
  try {
    // Most recent rows first; a scope can hold more rows than one read (industries: 845 on 2026-12-09).
    const previous = await db.from('market_watch_events').select('id,payload').eq('scope', scope)
      .order('last_observed_at', { ascending: false }).limit(500);
    if (previous.error) throw new Error('Could not read prior observations');
    const old = new Map((previous.data ?? []).map(row => [row.id as string, row.payload as WatchEvent]));
    const now = Date.now(); const checkedAt = new Date(now).toISOString();
    const collection = await collectMarketWatch(scope, now, fetch, old);
    await recordNewsTrouble(scope, collection.newsTrouble);
    if (!collection.coverage.some(item => item.available > 0)) throw new Error('All market watch sources unavailable');
    // A candidate outside that window is still an old event: read its row by id, or it would be
    // merged as new (firstSeenAt and history reset) and rewritten (2026-12-09 audit).
    const unseen = [...new Set(collection.candidates.map(candidate => candidate.id).filter(id => !old.has(id)))];
    for (let start = 0; start < unseen.length; start += 200) {
      const rows = await db.from('market_watch_events').select('id,payload').eq('scope', scope).in('id', unseen.slice(start, start + 200));
      if (rows.error) throw new Error('Could not read prior observations');
      for (const row of rows.data ?? []) old.set(row.id as string, row.payload as WatchEvent);
    }
    const events = collection.candidates.map(candidate => {
      const event = mergeWatchEvent(candidate, old.get(candidate.id), checkedAt);
      if (candidate.kind === 'circuit-breaker' || candidate.kind === 'sidecar') {
        const history = [...(old.get(candidate.id)?.history ?? []), ...noticeHistory(candidate)];
        // Older rows have no receipt URL. Replace them when that revision is rediscovered.
        const identified = new Set(history.filter(item => item.sourceUrl).map(item => `${item.asOf}:${item.status}`));
        const revisions = history.filter(item => item.sourceUrl || !identified.has(`${item.asOf}:${item.status}`));
        event.history = [...new Map(revisions.map(item => [item.sourceUrl ?? `${item.asOf}:${item.status}`, item])).values()]
          .sort((a, b) => Date.parse(a.asOf) - Date.parse(b.asOf)).slice(-20);
      }
      return event;
    });
    const priorRun = await db.from('market_watch_runs').select('last_run').eq('scope', scope).maybeSingle();
    if (priorRun.error) throw new Error('Could not read source health');
    const health = trackWatchSources(collection.coverage, priorRun.data?.last_run?.coverage || [], checkedAt);
    const run: WatchRun = { scope, checkedAt, coverage: health.coverage, warnings: collection.warnings };
    const published = await db.rpc('publish_market_watch', { p_scope: scope, p_owner: owner, p_events: events, p_run: run });
    publicRead.clear();
    if (published.error || published.data !== true) throw new Error('Could not publish market watch');
    if (health.alerts.length) await sendCronAlert({ jobName: `market-watch-${scope}`, stage: 'source-degraded',
      error: 'Sources have remained partially unavailable for at least 30 minutes',
      context: { sources: health.alerts, ...(collection.newsTrouble.failed.length ? { failedSearches: collection.newsTrouble.failed } : {}) } });
    return { skipped: false, count: events.length, ...run };
  } catch (error) {
    await db.rpc('publish_market_watch', { p_scope: scope, p_owner: owner, p_events: [], p_run: null, p_error: 'collection_failed' });
    throw error;
  } finally {
    publicRead.clear();
  }
}

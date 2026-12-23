'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import CompanyMark from '@/components/common/CompanyMark';
import StockChooser, { changeTone } from '@/components/stocks/StockChooser';
import { STOCK_KR } from '@/config/constants';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useModalViewport } from '@/hooks/useModalViewport';
import { useMarketToday, useStockGlances, type LoadedGlance } from '@/hooks/useStockGlances';
import { logApiCall } from '@/lib/apiLogger';
import { clearGuestWatchlist, readGuestWatchlist } from '@/lib/guestWatchlist';
import { marketTodayLabel } from '@/lib/marketToday';
import { saveStarterStocks, type StarterStock } from '@/lib/starterStocks';
import { changeText, glanceMarket, koreanDayLabel, newsAgeLabel, priceText, quoteTimeLabel } from '@/lib/stockGlance';
import { MAX_STOCK_PICKS, hasPick, togglePick, type StockPick } from '@/lib/stockPicks';
import StarterMarket from './StarterMarket';
import StarterPrice from './StarterPrice';
import styles from './OnboardingStart.module.css';

type View = 'pick' | 'today' | 'price' | 'market';

function Story({ pick, loaded, now, held, onHeld, onRetry }: {
  pick: StockPick; loaded: LoadedGlance | undefined; now: number; held: boolean; onHeld: (held: boolean) => void; onRetry: () => void;
}) {
  const glance = loaded?.status === 'ready' ? loaded.data : null;
  const news = glance?.news[0];
  const term = news?.terms[0];
  const titleId = `starter-${pick.symbol.replace(/[^A-Za-z0-9]/g, '-')}`;
  return <section className={styles.story} aria-labelledby={titleId} aria-busy={!loaded || loaded.status === 'loading'}>
    <div className={styles.storyHead}><CompanyMark symbol={pick.symbol} /><div>
      <h2 id={titleId}>{pick.name}</h2>
      {glance?.quote && <p>{priceText(glance.quote, glance.market)} <strong className={changeTone(glance.quote.changePct)}>{changeText(glance.quote.changePct)}</strong></p>}
    </div></div>
    {(!loaded || loaded.status === 'loading') && <div role="status"><span className="sr-only">{pick.name} 소식을 불러오고 있어요</span><span className={styles.skeleton} /><span className={styles.skeleton} /></div>}
    {loaded?.status === 'failed' && <div className={styles.failed}><p>지금은 이 종목 소식을 불러오지 못했어요.</p><button type="button" className={styles.retry} onClick={onRetry}>다시 불러오기</button></div>}
    {glance && <>
      <p className={styles.asOf}>{glance.quote ? `${quoteTimeLabel(glance.quote.asOf, glance.market)} · 전날 마감 대비` : '지금은 가격을 불러오지 못했어요.'}</p>
      {glance.summary && <p className={styles.what}>{glance.summary}</p>}
      {news ? <div className={styles.news}>
        <a href={news.url} target="_blank" rel="noopener noreferrer">{news.title}<span className="sr-only"> (새 창)</span></a>
        <span>{news.source} · {newsAgeLabel(news.at, now)}</span>
        {term && <p><strong>{term.title}</strong> {term.meaning}</p>}
      </div> : <p className={styles.muted}>{glance.newsStatus === 'unavailable' ? '지금은 기사를 불러오지 못했어요.' : '최근 3일 동안 이 회사 이름이 들어간 기사를 찾지 못했어요.'}</p>}
    </>}
    <div className={styles.own}><span id={`${titleId}-own`}>이 종목, 갖고 있나요?</span>
      <div className={styles.segments} role="group" aria-labelledby={`${titleId} ${titleId}-own`}>
        <button type="button" aria-pressed={!held} onClick={() => onHeld(false)}>관심만</button>
        <button type="button" aria-pressed={held} onClick={() => onHeld(true)}>갖고 있어요</button>
      </div></div>
  </section>;
}

/**
 * 가입 직후 첫 안내: 종목 하나를 고르면 오늘 있었던 일을 먼저 보여 주고, 그대로 담아 시작한다(2026-12-24).
 * 소개 화면에서 이미 고른 사람은 그 종목의 오늘 소식부터 본다. 아무것도 고르기 어려우면 시장 이야기 하나로 시작한다.
 */
export default function OnboardingStart({ userName, onComplete }: { userName: string; onComplete: () => void }) {
  // HomeContent renders this on the client only, so the browser list is readable here.
  const [guest] = useState<StockPick[]>(() => readGuestWatchlist().map(entry => ({ symbol: entry.symbol, name: STOCK_KR[entry.symbol] || entry.name || entry.symbol })));
  const fromIntro = guest.length > 0;
  const [view, setView] = useState<View>(fromIntro ? 'today' : 'pick');
  const [picks, setPicks] = useState<StockPick[]>(guest);
  const [owned, setOwned] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [now] = useState(() => Date.now());
  const { loaded, load } = useStockGlances();
  const market = useMarketToday();
  const screen = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useModalViewport(true, screen);
  useFocusTrap(true, screen);

  const shown = picks.slice(0, MAX_STOCK_PICKS);
  const rest = picks.slice(MAX_STOCK_PICKS);
  const held = picks.filter(pick => owned[pick.symbol]);

  useEffect(() => { guest.slice(0, MAX_STOCK_PICKS).forEach(pick => load(pick.symbol)); }, [guest, load]);
  // 어느 화면까지 봤는지만 남긴다. 종목과 금액은 남기지 않는다.
  useEffect(() => { void logApiCall(`onboarding_${view}`, undefined, fromIntro ? { from: 'about' } : {}); }, [view, fromIntro]);

  const go = useCallback((next: View) => {
    setError('');
    setQuery('');
    setView(next);
    requestAnimationFrame(() => {
      screen.current?.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    });
  }, []);

  const save = (prices: Record<string, { avgCost: number; shares: number }> = {}) => {
    const stocks: StarterStock[] = picks.map(pick => ({ ...pick, held: prices[pick.symbol] }));
    const result = saveStarterStocks(stocks);
    if (!result.ok) { setError(result.message); return; }
    void logApiCall('onboarding_complete', undefined, { holding: result.holding, watching: result.watching });
    onComplete();
  };
  /** 종목 없이 끝낸다. 소개 화면에서 고른 목록은 "담지 않고"를 직접 고른 때만 지운다. */
  const leave = (action: 'later' | 'without' | 'market') => {
    if (action === 'without') clearGuestWatchlist();
    void logApiCall(action === 'market' ? 'onboarding_complete' : 'onboarding_skip', undefined, { view, action });
    onComplete();
  };

  const markets = new Set(picks.map(pick => glanceMarket(pick.symbol)));
  const lines = market.filter(item => markets.has(item.market));
  const todayTitle = picks.length === 1 ? `${picks[0].name}, 오늘은 이랬어요`
    : !fromIntro ? '고른 종목, 오늘은 이랬어요'
    : picks.length > MAX_STOCK_PICKS ? '골라 둔 종목, 오늘은 이랬어요' : `골라 둔 ${picks.length}개, 오늘은 이랬어요`;
  const failure = error && <p role="alert" className={styles.error}>{error}</p>;
  const back = view === 'price' ? 'today' : view === 'market' || (view === 'today' && !fromIntro) ? 'pick' : null;

  return <div ref={screen} className={styles.screen} role="dialog" aria-modal="true" aria-label="주비 시작 안내"><div className={styles.inner}>
    <div className={styles.top}>
      {back ? <button type="button" onClick={() => go(back)}><span aria-hidden="true">← </span>뒤로</button> : <span />}
      <button type="button" onClick={() => leave('later')}>나중에 할게요</button>
    </div>

    {view === 'pick' && <>
      <div className={styles.body}>
        <div className={styles.hello}>
          <Image src="/illustrations/joobi/sprout-rig-384.webp" alt="" width={64} height={64} priority />
          <p>{userName ? `${userName}님, 반가워요.` : '반가워요.'} 주비예요.</p>
        </div>
        <h1 ref={heading} tabIndex={-1} data-dialog-initial-focus="" className={styles.title}>어떤 주식이 궁금하세요?</h1>
        <p className={styles.lead}>갖고 있거나 눈여겨본 종목을 골라 주세요. 오늘 무슨 일이 있었는지 바로 챙겨 드릴게요.</p>
        <StockChooser twoColumns picks={picks} loaded={loaded} load={load} query={query} onQuery={setQuery}
          onToggle={pick => setPicks(current => togglePick(current, pick))}
          onFound={pick => { load(pick.symbol); setPicks(current => hasPick(current, pick.symbol) ? current : togglePick(current, pick)); setQuery(''); }} />
      </div>
      {/* 찾는 동안에는 결과가 자판과 아래 단추에 가리지 않게 단추를 접는다. */}
      {!query.trim() && <div className={styles.bottom}>
        <button type="button" className={styles.cta} disabled={!picks.length} onClick={() => { picks.forEach(pick => load(pick.symbol)); go('today'); }}>
          {!picks.length ? '종목을 하나만 골라 주세요' : `${picks.length === 1 ? picks[0].name : `${picks.length}개 종목`} 오늘 소식 보기`}</button>
        <button type="button" className={styles.quiet} onClick={() => go('market')}>아직 고르기 어려우면 <u>오늘 시장 이야기부터</u></button>
      </div>}
    </>}

    {view === 'today' && <>
      <div className={styles.body}>
        <p className={styles.day}>주비가 챙긴 오늘 · {koreanDayLabel(now)}</p>
        <h1 ref={heading} tabIndex={-1} data-dialog-initial-focus="" className={styles.title}>{todayTitle}</h1>
        {lines.map(item => <p key={item.market} className={styles.marketLine}><b>{marketTodayLabel(item)}</b> {item.headline}. {item.summary}</p>)}
        {shown.map(pick => <Story key={pick.symbol} pick={pick} loaded={loaded[pick.symbol]} now={now} held={!!owned[pick.symbol]}
          onHeld={value => setOwned(current => ({ ...current, [pick.symbol]: value }))} onRetry={() => load(pick.symbol)} />)}
        {rest.length > 0 && <p className={styles.rest}>{rest.map(pick => pick.name).join(', ')} {rest.length}개도 함께 담아요.</p>}
      </div>
      <div className={styles.bottom}>
        {failure}
        <button type="button" className={styles.cta} onClick={() => held.length ? go('price') : save()}>
          {held.length ? '다음 · 산 가격 적기' : fromIntro ? '내 계정에 담고 시작하기' : '내 투자에 담고 시작하기'}</button>
        {fromIntro && <button type="button" className={styles.quiet} onClick={() => leave('without')}>담지 않고 시작하기 · 고른 목록은 지워요</button>}
      </div>
    </>}

    {view === 'price' && <StarterPrice held={held} loaded={loaded} headingRef={heading} error={failure} onSave={save} />}
    {view === 'market' && <StarterMarket now={now} lines={market} headingRef={heading} onStart={() => leave('market')} onPick={() => go('pick')} />}
  </div></div>;
}

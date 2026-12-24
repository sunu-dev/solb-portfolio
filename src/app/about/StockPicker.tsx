'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import StockChooser, { changeTone } from '@/components/stocks/StockChooser';
import { useMarketToday, useStockGlances, type LoadedGlance } from '@/hooks/useStockGlances';
import { addGuestWatchEntry } from '@/lib/guestWatchlist';
import { askLinkHref } from '@/lib/joobiAskLink';
import { usageEvent } from '@/lib/usageTelemetry';
import { marketTodayLabel } from '@/lib/marketToday';
import { describeEarnings, selectEarningsDisplay } from '@/lib/stockEarningsSchedule';
import {
  cardStories, changeText, glanceQuestion, koreanDayLabel, newsAgeLabel, priceText, quoteTimeLabel, sharedStory, type GlanceNews, type GlanceTerm,
} from '@/lib/stockGlance';
import { hasPick, togglePick, type StockPick } from '@/lib/stockPicks';
import styles from './StockPicker.module.css';

function TermChips({ terms }: { terms: GlanceTerm[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!terms.length) return null;
  const active = terms.find(term => term.id === open);
  return <div className={styles.terms}>
    <div className={styles.termRow}>
      {terms.map(term => <button key={term.id} type="button" className={styles.term} aria-expanded={open === term.id}
        onClick={() => setOpen(current => current === term.id ? null : term.id)}>{term.title}<span className="sr-only"> 뜻 보기</span></button>)}
    </div>
    {active && <p className={styles.termMeaning}><b>{active.title}</b> {active.meaning}</p>}
  </div>;
}

function GlanceCard({ pick, loaded, news, now, onRetry }: { pick: StockPick; loaded: LoadedGlance | undefined; news: GlanceNews | undefined; now: number; onRetry: () => void }) {
  if (!loaded || loaded.status === 'loading') return <li className={styles.card} aria-busy="true">
    <div className={styles.cardHead}><h3>{pick.name}</h3></div>
    <span className={styles.skeleton} /><span className={styles.skeletonWide} /><span className={styles.skeletonWide} />
  </li>;
  if (loaded.status === 'failed') return <li className={styles.card}>
    <div className={styles.cardHead}><h3>{pick.name}</h3></div>
    <p className={styles.muted}>지금은 이 종목 소식을 불러오지 못했어요.</p>
    <div className={styles.actions}>
      <button type="button" className={styles.ask} onClick={onRetry}>다시 불러오기</button>
      <Link href={`/?stock=${encodeURIComponent(pick.symbol)}`} className={styles.more}>종목 화면 열기 <ArrowRight size={16} aria-hidden="true" /></Link>
    </div>
  </li>;
  const glance = { ...loaded.data, name: pick.name || loaded.data.name };
  const earnings = selectEarningsDisplay(glance.earnings, now);
  const earningsCopy = earnings ? describeEarnings(earnings, now) : null;
  const question = glanceQuestion(glance, now);
  const fresh = news && now - Date.parse(news.at) < 24 * 3600000;
  return <li className={styles.card}>
    <div className={styles.cardHead}>
      <h3>{glance.name}<small>{glance.market === 'kr' ? '국내' : '미국'}</small></h3>
      {glance.quote && <p className={styles.price}>{priceText(glance.quote, glance.market)}
        <span className={changeTone(glance.quote.changePct)}>{changeText(glance.quote.changePct)}</span></p>}
    </div>
    {glance.quote && <p className={styles.asOf}>{quoteTimeLabel(glance.quote.asOf, glance.market)} · 전날 마감 대비</p>}
    {glance.summary && <><h4>무슨 회사예요?</h4><p>{glance.summary}</p></>}
    {news && <>
      <h4>{fresh ? '오늘 보도' : '최근 보도'}</h4>
      <p><a href={news.url} target="_blank" rel="noopener noreferrer" className={styles.headline}>{news.title}<span className="sr-only"> (새 창)</span></a>
        <span className={styles.source}> {news.source} · {newsAgeLabel(news.at, now)}</span></p>
      <TermChips terms={news.terms} />
    </>}
    {!news && glance.newsStatus === 'empty' && <><h4>최근 보도</h4><p className={styles.muted}>최근 3일 동안 이 회사 이름이 들어간 기사를 찾지 못했어요.</p></>}
    {earningsCopy && <><h4>{earningsCopy.headline}</h4><p>{earningsCopy.timing}</p>
      {earningsCopy.results?.map(line => <p key={line} className={styles.result}>{line}</p>)}</>}
    <div className={styles.actions}>
      <Link href={askLinkHref(question, glance.symbol)} className={styles.ask}>
        <Image src="/illustrations/joobi/sprout-rig-384.webp" alt="" width={24} height={24} />주비에게 “{question}”
      </Link>
      <Link href={`/?stock=${encodeURIComponent(glance.symbol)}`} className={styles.more}>종목 화면 열기 <ArrowRight size={16} aria-hidden="true" /></Link>
    </div>
  </li>;
}

/**
 * 소개 화면 첫 장면: 종목을 고르면 오늘 무슨 일이 있었는지 바로 보여 주고, 같은 기사에 함께 나온 종목은 묶어서 알려 준다.
 * 고른 종목은 "이 종목으로 시작하기"를 누를 때만 이 브라우저의 관심 목록에 담는다(서버 전송 없음, guestWatchlist).
 */
export default function StockPicker() {
  const router = useRouter();
  const [picks, setPicks] = useState<StockPick[]>([]);
  const [view, setView] = useState<'pick' | 'brief'>('pick');
  const { loaded, load } = useStockGlances();
  const market = useMarketToday();
  const [now, setNow] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setNow(Date.now()));
    return () => cancelAnimationFrame(frame);
  }, []);

  // 이용 기록: 처음 고른 순간만 한 번(어떤 종목인지는 남기지 않는다).
  const picked = useRef(false);
  const notePick = () => { if (!picked.current) { picked.current = true; usageEvent('about_pick'); } };
  const toggle = (pick: StockPick) => { notePick(); setPicks(current => togglePick(current, pick)); };

  const addFromSearch = (pick: StockPick) => {
    notePick();
    load(pick.symbol);
    setPicks(current => hasPick(current, pick.symbol) ? current : togglePick(current, pick));
    setQuery('');
  };

  // 보기가 바뀌면 판 머리로 옮기고 제목에 초점을 둔다(위쪽 고정 머리에 가리지 않게 scroll-margin).
  const switchView = (next: 'pick' | 'brief') => {
    if (next === 'brief') { picks.forEach(pick => load(pick.symbol)); usageEvent('about_brief'); }
    setView(next);
    requestAnimationFrame(() => {
      if ((panel.current?.getBoundingClientRect().top ?? 0) < 80) panel.current?.scrollIntoView({ block: 'start' });
      heading.current?.focus({ preventScroll: true });
    });
  };

  const ready = picks.map(pick => loaded[pick.symbol]).flatMap(item => item?.status === 'ready' ? [item.data] : []);
  const shared = sharedStory(ready.map(glance => ({ ...glance, name: picks.find(pick => pick.symbol === glance.symbol)?.name || glance.name })));
  const stories = cardStories(ready, shared?.news.title);
  const markets = new Set(picks.map(pick => (/\.K[SQ]$/.test(pick.symbol) ? 'kr' : 'us')));
  const marketLines = market.filter(item => markets.has(item.market));

  const start = () => {
    usageEvent('about_start');
    // 로그인 기록이 있는 브라우저는 계정 화면으로만 보낸다(비로그인 목록은 로그인하면 걷어내므로 담지 않는다).
    if (document.documentElement.dataset.authHint !== 'member') picks.forEach(pick => addGuestWatchEntry(pick));
    router.push('/');
  };

  return <section ref={panel} className={styles.panel} aria-labelledby={view === 'pick' ? 'picker-title' : 'brief-title'}>
    {view === 'pick' ? <>
      <div className={styles.hello}>
        <Image src="/illustrations/joobi/sprout-rig-384.webp" alt="" width={64} height={64} priority />
        <p className={styles.bubble}>안녕하세요, 주비예요.</p>
      </div>
      <h2 id="picker-title" ref={heading} tabIndex={-1} className={styles.question}>어떤 주식이 궁금하세요?</h2>
      <p className={styles.lead}>갖고 있거나 눈여겨본 종목을 골라 보세요. 오늘 무슨 일이 있었는지 제가 챙겨 볼게요.</p>
      <StockChooser picks={picks} loaded={loaded} load={load} query={query} onQuery={setQuery} onToggle={toggle} onFound={addFromSearch} />
      <div className={styles.footer}>
        <button type="button" className={styles.primary} disabled={!picks.length} onClick={() => switchView('brief')}>
          {picks.length ? `${picks.length}개 종목, 오늘 무슨 일 있었는지 보기` : '종목을 골라 주세요'}
        </button>
      </div>
    </> : <>
      <p className={styles.day}>주비가 챙긴 오늘{now ? ` · ${koreanDayLabel(now)}` : ''}</p>
      <h2 id="brief-title" ref={heading} tabIndex={-1} className={styles.question}>고른 종목, 오늘은 이랬어요</h2>
      {marketLines.length > 0 && <ul className={styles.market}>
        {marketLines.map(item => <li key={item.market}><span>{marketTodayLabel(item)}</span> {item.headline} · {item.summary}</li>)}
      </ul>}
      {shared && <section className={styles.thread} aria-labelledby="shared-title">
        <p id="shared-title" className={styles.threadLabel}>고른 종목 {shared.symbols.length}개가 같은 기사에 함께 나왔어요</p>
        <p><a href={shared.news.url} target="_blank" rel="noopener noreferrer" className={styles.headline}>{shared.news.title}<span className="sr-only"> (새 창)</span></a>
          <span className={styles.source}> {shared.news.source}{now ? ` · ${newsAgeLabel(shared.news.at, now)}` : ''}</span></p>
        <TermChips terms={shared.news.terms} />
        <Link className={styles.more} href={askLinkHref(`“${shared.news.title}” 이 기사 무슨 말이야? 쉽게 풀어 줘`)}>주비에게 이 기사 풀어 달라고 하기 <ArrowRight size={16} aria-hidden="true" /></Link>
      </section>}
      <ul className={styles.cards}>
        {now !== null && picks.map(pick => <GlanceCard key={pick.symbol} pick={pick} loaded={loaded[pick.symbol]} news={stories[pick.symbol]} now={now} onRetry={() => load(pick.symbol)} />)}
      </ul>
      <p className={styles.note}>주비는 오늘 있었던 일과 출처를 모아 보여 줘요. 사고팔 종목을 추천하지 않아요.</p>
      <button type="button" className={styles.back} onClick={() => switchView('pick')}>← 종목 다시 고르기</button>
      <div className={styles.footer}>
        <button type="button" className={styles.primary} onClick={start}>이 종목으로 주비 시작하기 · 가입 없이</button>
        <Link href="/?signup=1" className={styles.secondaryLink}>알림까지 받으려면 <u>카카오로 무료 시작</u></Link>
      </div>
    </>}
  </section>;
}

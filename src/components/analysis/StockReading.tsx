'use client';

import {
  Fragment, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type MouseEvent, type ReactNode, type RefObject,
} from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronRight, X } from 'lucide-react';
import {
  getStockReadingPage, readingMentions,
  type ReadingContext, type ReadingPage, type ReadingRef,
} from '@/lib/stockReadingGraph';
import { readingKey, readingLocation, stockReadingHref } from '@/lib/stockReadingLocation';
import { openStockDictionary } from '@/lib/dictionaryNavigation';
import { fetchDetailCompanyProfile } from '@/lib/fetchDetailCompanyProfile';
import type { DetailCompanyProfile } from '@/lib/companyBusinessProfile';
import { fundProfile } from '@/lib/fundExploration';
import FinancialText from '../common/FinancialText';
import ReadingText from '../common/ReadingText';
import SaveTermButton from '../learning/SaveTermButton';
import { StockReadingContext } from './StockReadingContext';
import styles from './StockReading.module.css';
import readingUI from '../ui/ReadingUI.module.css';

const navigationEvent = 'joobi-reading-navigation';
const locationSnapshot = () => window.location.href;
const serverSnapshot = () => '';
function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener);
  window.addEventListener(navigationEvent, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(navigationEvent, listener);
  };
}

interface Visit {
  symbol: string;
  key: string;
  id: string;
  depth: number;
  fromDetail: boolean;
  previousTitle: string;
}
interface Place { top: number; link?: string; offset?: number; expanded: string[] }
interface DetailReturn { symbol: string; section?: string; link: string; index: number; offset: number }

function linkPlace(element: Element) {
  return element.getAttribute('data-reader-place') ?? element.getAttribute('href') ??
    element.getAttribute('aria-label') ?? element.textContent?.trim();
}

function matchingDetailLinks(body: HTMLElement, section: string | undefined, link: string) {
  const scope = section ? body.querySelector<HTMLElement>(`#${CSS.escape(section)}`) : body;
  return scope ? [...scope.querySelectorAll<HTMLElement>('a, button[data-financial-term]')].filter(el => linkPlace(el) === link) : [];
}

function isPlainClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function StockReadingLink({ to, children, className, label, place }: {
  to: ReadingRef; children: ReactNode; className?: string; label?: string; place?: string;
}) {
  const reader = useContext(StockReadingContext);
  if (!reader) return <>{children}</>;
  return <a href={reader.href(to)} className={className} aria-label={label} data-reader-link={readingKey(to)} data-reader-place={place}
    onClick={event => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      reader.open(to, event.currentTarget);
    }}>{children}</a>;
}

function Passage({ text, page, section = 'lead' }: { text: string; page: ReadingPage; section?: string }) {
  const mentions = readingMentions(text, page);
  return <>{mentions.map(({ start, end, link }, index) => {
    const before = text.slice(index ? mentions[index - 1].end : 0, start);
    return <Fragment key={start}>
      {before && <ReadingText>{before}</ReadingText>}
      <StockReadingLink to={link.ref} place={section + ':' + readingKey(link.ref)} className={styles.inline}>{text.slice(start, end)}</StockReadingLink>
    </Fragment>;
  })}<ReadingText>{text.slice(mentions.at(-1)?.end ?? 0)}</ReadingText></>;
}

export function StockReadingText({ children }: { children: string }) {
  const reader = useContext(StockReadingContext);
  return reader ? <Passage text={children} page={reader.root} /> : <FinancialText>{children}</FinancialText>;
}

export function StockReadingEntry({ target }: { target?: ReadingRef } = {}) {
  const reader = useContext(StockReadingContext);
  const featured = reader?.root.links.find(link => target ? link.ref.kind === target.kind && link.ref.id === target.id
    : link.ref.kind !== 'term' || !link.ref.id.startsWith('chart-'));
  if (!featured) return null;
  return <nav className={styles.entry} aria-label="관련 읽을거리" data-stock-reading-entry>
    <StockReadingLink to={featured.ref} className={styles.featuredLink}>
      <BookOpen size={17} strokeWidth={1.7} aria-hidden="true" />
      <span>{featured.shortTitle ?? featured.title}</span>
      <ChevronRight size={15} aria-hidden="true" />
    </StockReadingLink>
  </nav>;
}

function ReaderDialog({ page, visitId, places, previousTitle, origin, onBack, onClose, detailsHref, onDetails }: {
  page: ReadingPage | null; visitId: string; places: Map<string, Place>; previousTitle: string;
  origin: string; onBack: () => void; onClose: () => void; detailsHref: string; onDetails: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const restoration = useRef<{ id: string; wanted?: Place; active: boolean } | null>(null);
  const applying = useRef(false);
  const scope = page?.sections.find(section => section.kind === 'scope');
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => { el.close(); restoration.current = null; };
  }, []);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    if (restoration.current?.id !== visitId) restoration.current = { id: visitId, wanted: places.get(visitId), active: true };
    if (!restoration.current.active) return;
    const place = restoration.current.wanted;
    applying.current = true;
    for (const fold of el.querySelectorAll<HTMLDetailsElement>('details[data-fold]')) {
      fold.open = !!place?.expanded.includes(fold.dataset.fold!);
    }
    const target = place?.link ? [...el.querySelectorAll<HTMLElement>('a,button,summary')].find(link => linkPlace(link) === place.link) : null;
    if (target) {
      const fold = target.closest('details');
      if (fold && !target.matches('summary')) fold.open = true;
    }
    (target ?? title.current)?.focus({ preventScroll: true });
    el.scrollTop = place?.top ?? 0;
    if (target && place?.offset !== undefined) {
      el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - place.offset;
    }
    applying.current = false;
    if (!place) restoration.current.active = false;
  }, [places, visitId, page]);
  const releasePlace = () => { if (restoration.current) restoration.current.active = false; };
  const remember = (target?: Element | null) => {
    const el = body.current;
    if (!el || applying.current) return;
    const focused = target ?? document.activeElement;
    let link = places.get(visitId)?.link;
    let offset = places.get(visitId)?.offset;
    if (focused instanceof HTMLElement && el.contains(focused) && focused.matches('a,button,summary')) {
      link = linkPlace(focused);
      offset = focused.getBoundingClientRect().top - el.getBoundingClientRect().top;
    }
    const expanded = [...el.querySelectorAll<HTMLDetailsElement>('details[data-fold][open]')].map(fold => fold.dataset.fold!);
    places.set(visitId, { top: el.scrollTop, link, offset, expanded });
    if (places.size > 80) places.delete(places.keys().next().value!);
  };
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="stock-reading-title"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.sheet}>
      <header className={styles.bar}>
        <button type="button" onClick={onBack} aria-label={previousTitle + '로 돌아가기'}>
          <ArrowLeft size={18} aria-hidden="true" /><span>{previousTitle}</span>
        </button>
        <button type="button" className={styles.close} aria-label={origin + ' 상세로 돌아가기'} onClick={onClose}><X size={20} aria-hidden="true" /></button>
      </header>
      <div className={styles.scroll} ref={body} onScroll={() => remember()} onFocus={event => remember(event.target)}
        onWheel={releasePlace} onTouchStart={releasePlace} onPointerDown={releasePlace} onKeyDown={releasePlace}
        onClickCapture={event => { if (event.target instanceof Element) remember(event.target.closest('a,button,summary')); }}>
        <article className={styles.article} key={page ? readingKey(page.ref) : 'unavailable'}>
          {page && <p className={styles.category}>{page.kindLabel}</p>}
          <h2 id="stock-reading-title" ref={title} tabIndex={-1}>{page?.title ?? '문서를 찾을 수 없어요'}</h2>
          {page ? <>
            {page.summary && <p className={styles.lead}><Passage page={page} text={page.summary} /></p>}
            {page.sections.filter(section => section.kind !== 'scope').map(section => <section key={section.title}
              className={section.kind === 'watch' ? styles.watch : styles.chapter}>
              <h3>{section.title}</h3><p><Passage page={page} section={section.title} text={section.body} /></p>
            </section>)}
            {page.ref.kind === 'stock' && <a href={detailsHref} className={styles.detailLink} data-reader-place="stock-detail"
              onClick={event => { if (isPlainClick(event)) { event.preventDefault(); onDetails(); } }}>
              {page.title} 시세와 차트 <ArrowRight size={15} aria-hidden="true" />
            </a>}
            {page.ref.kind === 'term' && <div className={styles.dictionary}>
              <SaveTermButton termId={page.ref.id} compact />
              <button type="button" onClick={() => openStockDictionary(page.ref.id)}>내 주식사전 열기</button>
            </div>}
            {(!!page.sources.length || scope) && <details data-fold="sources" className={styles.sources}>
              <summary className={readingUI.disclosure}>{scope ? '출처와 해석 범위' : '설명의 출처'}</summary>
              {scope && <p><Passage page={page} section={scope.title} text={scope.body} /></p>}
              <ul>{page.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.label} <ArrowUpRight size={14} aria-hidden="true" /><span className="sr-only"> (새 창)</span>
              </a></li>)}</ul>
            </details>}
            {!!page.links.length && <nav aria-label="이 글에서 이어 읽기" className={styles.related}>
              <h3>이어서 읽기</h3>
              {page.links.slice(0, 2).map(link => <RelatedLink key={readingKey(link.ref)} link={link} />)}
              {page.links.length > 2 && <details data-fold="related">
                <summary className={readingUI.disclosure}>관련 글 {page.links.length - 2}개 더 보기</summary>
                {page.links.slice(2).map(link => <RelatedLink key={readingKey(link.ref)} link={link} />)}
              </details>}
            </nav>}
          </> : <p className={styles.lead}>상세로 돌아가 관련 문서를 다시 선택해 주세요.</p>}
        </article>
      </div>
    </div>
  </dialog>;
}

function RelatedLink({ link }: { link: ReadingPage['links'][number] }) {
  return <StockReadingLink to={link.ref} className={styles.row} place={'related:' + readingKey(link.ref)}>
    <span><strong>{link.shortTitle ?? link.title}</strong><small>{link.reason}</small></span><ChevronRight size={16} aria-hidden="true" />
  </StockReadingLink>;
}

export function StockReadingProvider({ context, onStock, scrollRef, onReturn, children }: {
  context: ReadingContext; onStock: (symbol: string) => void; scrollRef: RefObject<HTMLDivElement | null>;
  onReturn: () => void; children: ReactNode;
}) {
  const location = useSyncExternalStore(subscribe, locationSnapshot, serverSnapshot);
  const { symbol, name, isFund, profile } = context;
  const stock = useMemo(() => ({ symbol, name, isFund, profile }), [symbol, name, isFund, profile]);
  const root = useMemo(() => getStockReadingPage({ kind: 'stock', id: symbol }, stock), [stock, symbol]);
  const ref = useMemo(() => readingLocation(location, symbol), [location, symbol]);
  const base = useMemo(() => ref && getStockReadingPage(ref, stock), [stock, ref]);
  const peerSymbol = base?.ref.kind === 'stock' && base.ref.id !== symbol && !fundProfile(base.ref.id) ? base.ref.id : null;
  const [peer, setPeer] = useState<{ symbol: string | null; profile?: DetailCompanyProfile }>({ symbol: null });
  if (peer.symbol !== peerSymbol) setPeer({ symbol: peerSymbol });
  useEffect(() => {
    if (!peerSymbol) return;
    const controller = new AbortController();
    void fetchDetailCompanyProfile(peerSymbol, controller.signal).then(profile => {
      if (!controller.signal.aborted) setPeer({ symbol: peerSymbol, profile });
    });
    return () => controller.abort();
  }, [peerSymbol]);
  const article = useMemo(() => ref && peerSymbol && peer.symbol === peerSymbol && peer.profile
    ? getStockReadingPage(ref, stock, peer.profile) : base, [ref, stock, peerSymbol, peer, base]);
  const [places] = useState(() => new Map<string, Place>());
  const trigger = useRef<HTMLElement | null>(null);
  const openSymbol = useRef<string | null>(null);
  const state: Visit | undefined = location ? window.history.state?.joobiReading : undefined;
  const visit = ref && state?.symbol === symbol && state.key === readingKey(ref) ? state : undefined;
  const href = (target: ReadingRef) => stockReadingHref(location, symbol, target);
  const open = (target: ReadingRef, element: HTMLElement) => {
    if (ref && readingKey(ref) === readingKey(target)) return;
    if (!ref) {
      trigger.current = element;
      const body = scrollRef.current;
      const link = linkPlace(element);
      if (body && link) {
        const section = element.closest('[id^="anchor-"]')?.id;
        const origin: DetailReturn = {
          symbol, section, link, index: matchingDetailLinks(body, section, link).indexOf(element),
          offset: element.getBoundingClientRect().top - body.getBoundingClientRect().top,
        };
        window.history.replaceState({ ...window.history.state, joobiReadingReturn: origin }, '');
      }
    }
    const next: Visit = {
      symbol, key: readingKey(target), id: crypto.randomUUID(), depth: (visit?.depth ?? 0) + 1,
      fromDetail: !ref || !!visit?.fromDetail, previousTitle: article?.title ?? root?.title ?? symbol,
    };
    window.history.pushState({ ...window.history.state, joobiReading: next }, '', href(target));
    window.dispatchEvent(new Event(navigationEvent));
  };
  const close = () => {
    if (visit?.fromDetail && visit.depth > 0) {
      window.history.go(-visit.depth);
    } else {
      window.history.replaceState({ ...window.history.state, joobiReading: null }, '', stockReadingHref(location, symbol, null));
      window.dispatchEvent(new Event(navigationEvent));
    }
  };
  const isOpen = !!ref;
  useLayoutEffect(() => {
    if (isOpen) { openSymbol.current = symbol; return; }
    if (openSymbol.current !== symbol) return;
    openSymbol.current = null;
    const element = trigger.current;
    trigger.current = null;
    if (element?.isConnected) { onReturn(); element.focus({ preventScroll: true }); return; }
    const saved: DetailReturn | undefined = window.history.state?.joobiReadingReturn;
    const body = scrollRef.current;
    if (!body || saved?.symbol !== symbol || saved.index < 0) return;
    onReturn();
    // A trip through a peer's price chart remounts this stock's detail DOM.
    const restore = () => {
      const target = matchingDetailLinks(body, saved.section, saved.link)[saved.index];
      if (!target) return false;
      for (let node = target.parentElement; node && node !== body; node = node.parentElement) {
        if (node instanceof HTMLDetailsElement) node.open = true;
      }
      target.focus({ preventScroll: true });
      body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top - saved.offset;
      return true;
    };
    if (restore()) return;
    const observer = new MutationObserver(() => { if (restore()) stop(); });
    const inputs = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    const stop = () => {
      observer.disconnect();
      for (const event of inputs) body.removeEventListener(event, stop);
    };
    observer.observe(body, { subtree: true, childList: true });
    for (const event of inputs) body.addEventListener(event, stop, { passive: true });
    return stop;
  }, [isOpen, symbol, scrollRef, onReturn]);
  if (!root) return <>{children}</>;
  return <StockReadingContext.Provider value={{ root, href, open }}>
    {children}
    {ref && <ReaderDialog page={article} visitId={visit?.id ?? location} places={places}
      origin={root.title} previousTitle={visit?.previousTitle ?? root.title}
      onBack={() => { if (visit && visit.depth > 0) window.history.back(); else close(); }} onClose={close}
      detailsHref={stockReadingHref(location, ref.id, null)}
      onDetails={() => { if (ref.id === symbol) close(); else onStock(ref.id); }} />}
  </StockReadingContext.Provider>;
}

'use client';
import readingUI from '../ui/ReadingUI.module.css';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { isLegacyChapter, isShelfVisible, loadChapters, subscribeChapters, type ArchivedChapter } from '@/utils/chapterArchive';
import { coverageNote, koreanDayLabel, moverLabel, stockDisplayName } from '@/utils/monthlyChapter';
import styles from './ChapterShelf.module.css';

const pct = (value: number | null) => value === null || !Number.isFinite(value) ? '기록 없음' : `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
const tone = (value: number | null) => value === null || !Number.isFinite(value) ? 'unknown' : value > 0 ? 'gain' : value < 0 ? 'loss' : 'flat';
/** 예전 방식 기록의 숫자는 사실처럼 보여주지 않는다. */
const shownPct = (chapter: ArchivedChapter) => isLegacyChapter(chapter) ? null : chapter.totalPctReturn;
const basisOf = (chapter: ArchivedChapter) => [
  chapter.quantityDate ? `${koreanDayLabel(chapter.quantityDate)} 보유 수량 기준` : null,
  chapter.coverage ? coverageNote(chapter.coverage.covered, chapter.coverage.total) : null,
].filter(Boolean).join(' · ');
const count = (value: number) => Number.isFinite(value) && value >= 0 ? Math.floor(value).toLocaleString('ko-KR') : '—';
function month(id: string) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(id);
  return match ? { year: match[1], number: match[2], label: `${match[1]}년 ${Number(match[2])}월` } : { year: '기록', number: '—', label: '날짜 미확인' };
}

export default function ChapterShelf({ chapters: supplied, onSelect }: { chapters?: ArchivedChapter[]; onSelect?: (chapterId: string) => void } = {}) {
  const [saved, setSaved] = useState<ArchivedChapter[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState({ back: false, forward: false });
  const readerId = useId();
  const updateScroll = useCallback(() => {
    const el = rail.current;
    if (!el) return;
    const back = el.scrollLeft > 1;
    const forward = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setScrollable(previous => previous.back === back && previous.forward === forward ? previous : { back, forward });
  }, []);
  useEffect(() => {
    if (supplied !== undefined) return;
    const refresh = () => setSaved(loadChapters());
    const unsubscribe = subscribeChapters(refresh);
    const frame = requestAnimationFrame(refresh);
    return () => { cancelAnimationFrame(frame); unsubscribe(); };
  }, [supplied]);
  const chapters = supplied ?? saved;
  const sorted = chapters ? [...chapters].filter(ch => ch && typeof ch.chapterId === 'string' && isShelfVisible(ch)).sort((a, b) => b.chapterId.localeCompare(a.chapterId)) : [];
  useEffect(() => {
    if (!rail.current) return;
    const observer = new ResizeObserver(updateScroll);
    observer.observe(rail.current);
    return () => observer.disconnect();
  }, [sorted.length, updateScroll]);
  const selected = sorted.find(ch => ch.chapterId === selectedId) ?? sorted[0];
  const date = selected ? month(selected.chapterId) : null;
  const legacy = selected ? isLegacyChapter(selected) : false;
  const champion = selected && !legacy ? selected.championSymbol : null;
  const championName = champion ? stockDisplayName(champion) : null;
  const select = (chapter: ArchivedChapter) => { setSelectedId(chapter.chapterId); onSelect?.(chapter.chapterId); };
  const scroll = (direction: number) => rail.current?.scrollBy({ left: direction * rail.current.clientWidth * .8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });

  return <section className={styles.panel} aria-label="챕터 책장">
    <header className={styles.header}>
      <div><h2>챕터 책장 <span>{sorted.length}권</span></h2><p>한 달의 투자 결과를 한 권씩 모아요.</p></div>
      <BookOpen size={20} aria-hidden="true" />
    </header>
    {!chapters ? <p role="status" className={styles.empty}>기록을 불러오고 있어요.</p> : !selected || !date ? <div className={styles.empty}>
      <BookOpen size={30} strokeWidth={1.3} aria-hidden="true" /><div><h3>첫 번째 책이 만들어질 거예요</h3><p>지난달의 보유 종목과 가격 자료가 준비되면<br />한 달의 기록이 여기에 쌓여요.</p></div>
    </div> : <>
      <div className={styles.reader} id={readerId}>
        <div className={styles.coverStage} aria-hidden="true">
          <div className={styles.cover} data-tone={tone(shownPct(selected))}>
            <span className={styles.coverYear}>{date.year}</span>
            <span className={styles.coverMonth}>{date.number}<small>월</small></span>
            <span className={styles.coverTitle}>나의 투자 기록</span>
            <span className={styles.coverBrand}>joobi</span>
          </div>
        </div>
        <div className={styles.record} aria-live="polite" aria-atomic="true">
          <span className={styles.date}>{date.label}</span>
          <h3>{selected.keyword?.trim() || '한 달의 기록'}</h3>
          <dl className={styles.metrics}>
            <div className={styles.returnMetric}><dt>{date.number === '—' ? '주가 변화' : `${Number(date.number)}월 주가 변화`}</dt>{legacy
              ? <><dd data-tone="unknown">예전 방식 기록</dd><p className={styles.basis}>예전 방식으로 계산한 기록이라 숫자는 보여드리지 않아요.</p></>
              : <><dd data-tone={tone(selected.totalPctReturn)}>{pct(selected.totalPctReturn)}</dd>{basisOf(selected) && <p className={styles.basis}>{basisOf(selected)}</p>}</>}</div>
            <div><dt>남긴 메모</dt><dd>{count(selected.notesCount)}<small>개</small></dd></div>
            <div><dt>메모한 날</dt><dd>{count(selected.memoStreak)}<small>일</small></dd></div>
          </dl>
        </div>
      </div>
      {sorted.length > 1 && <div className={styles.archive}>
        <div className={styles.archiveHeading}><span>지난 기록 골라보기</span><div><button aria-label="앞쪽 기록 보기" disabled={!scrollable.back} onClick={() => scroll(-1)}><ChevronLeft size={17} /></button><button aria-label="뒤쪽 기록 보기" disabled={!scrollable.forward} onClick={() => scroll(1)}><ChevronRight size={17} /></button></div></div>
        <div ref={rail} onScroll={updateScroll} className={styles.books} role="group" aria-label="월별 투자 기록">
          {sorted.map(ch => { const period = month(ch.chapterId); const value = shownPct(ch); return <button key={ch.chapterId} className={styles.book} aria-pressed={selected.chapterId === ch.chapterId} aria-controls={readerId} aria-label={`${period.label} 기록, ${value === null ? '예전 방식 기록' : `주가 변화 ${pct(value)}`}`} onClick={() => select(ch)}>
            <span className={styles.spine} data-tone={tone(value)} aria-hidden="true"><span>{period.year}</span><strong>{period.number}<small>월</small></strong><span>{value === null ? '예전 기록' : pct(value)}</span></span>
            <span className={styles.bookState}>{selected.chapterId === ch.chapterId ? '읽는 중' : `${Number(period.number) || '—'}월 기록`}</span>
          </button>; })}
        </div>
      </div>}
      <details className={styles.details} key={selected.chapterId}>
        <summary className={readingUI.disclosure}>이 달의 기록 자세히 보기 </summary>
        {legacy ? <p className={styles.legacyNote}>이 기록은 예전 방식으로 계산했어요. 지금 기준으로 다시 계산할 자료가 없어 종목·날짜별 숫자는 보여드리지 않아요.</p> : <dl className={styles.highlights}>
          <div><dt>{`이 달 ${moverLabel(selected.championPctReturn ?? 0)}`}</dt><dd>{championName ?? '기록 없음'}{championName && <span data-tone={tone(selected.championPctReturn)}>{pct(selected.championPctReturn)}</span>}</dd></div>
          <div><dt>{(selected.bestDayPctChange ?? 0) < 0 ? '기록 중 평가금액이 가장 적게 줄어든 날' : '기록 중 평가금액이 가장 많이 늘어난 날'}</dt><dd>{selected.bestDayDate ? koreanDayLabel(selected.bestDayDate) : '기록 없음'}{selected.bestDayDate && <span data-tone={tone(selected.bestDayPctChange)}>{pct(selected.bestDayPctChange)}</span>}</dd></div>
        </dl>}
        <div className={styles.explanation}><strong>주가 변화는 어떻게 계산하나요?</strong><p>전달 마지막 거래일 종가에서 그 달 마지막 거래일 종가까지 주가가 얼마나 움직였는지를, 적어 둔 날의 보유 수량으로 계산했어요. 비율은 같은 종목들의 시작 금액과 비교한 값이에요. 그 달에 사고판 내역과 입출금은 반영하지 않아 실제 계좌 수익과 다를 수 있어요. 원화 금액은 계산한 날의 환율로 바꿨어요.</p><p>이 책장은 지금 쓰는 기기에 저장돼요. 다른 기기에서는 따로 쌓여요. 개별 메모 내용은 해당 종목의 기록에서 확인할 수 있어요.</p></div>
      </details>
    </>}
  </section>;
}

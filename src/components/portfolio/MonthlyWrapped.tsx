'use client';

import { useEffect, useState, useMemo } from 'react';
import { usePortfolioStore } from '@/store/portfolioStore';
import { formatDisplayAmount, resolveUsdKrw } from '@/utils/koreanNumber';
import {
  computeChapterTime,
  buildChapterStats,
  coverageNote,
  koreanDayLabel,
  moverLabel,
  stockDisplayName,
} from '@/utils/monthlyChapter';
import {
  isLegacyChapter,
  loadChapters,
  subscribeChapters,
  type ArchivedChapter,
} from '@/utils/chapterArchive';

/**
 * Monthly Wrapped — 풀스크린 회고 모달.
 *
 * - 이번 달(chapterId 없음 또는 이번 달): 홈 '이번 달 기록' 카드와 같은 계산(`buildChapterStats`).
 * - 지난 달(책장에서 고른 chapterId): 그 달에 저장된 기록만 쓴다. 지금 달의 숫자로 대신하지 않는다.
 *   예전 방식으로 계산한 기록은 숫자를 보여주지 않는다.
 *
 * 슬라이드: 표지 → 가격 변화 → 가장 많이 오른 종목 → 평가금액이 가장 많이 늘어난 날 → 메모 → 마무리.
 * 예전의 '30일 전과 지금'(평가손익과 이번 달 가격 변화를 섞어 비교)은 기준이 달라 뺐다.
 */
interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** 책장에서 고른 달(YYYY-MM). 없으면 이번 달. */
  chapterId?: string;
}

export interface WrappedView {
  mode: 'live' | 'archived';
  monthLabel: string;
  coverTitle: string;
  coverCaption: string;
  /** null이면 숫자 없이 예전 기록 안내 */
  change: { amountKrw: number; pct: number; basis: string; coverage: string | null } | null;
  mover: { symbol: string; pct: number } | null;
  bestDay: { date: string; pct: number; amountKrw: number | null } | null;
  memo: { title: string; value: number; caption: string };
  keyword: string | null;
}

function readKeyword(chapterId: string): string | null {
  try {
    const value = localStorage.getItem(`solb_chapter_keyword_${chapterId}`);
    return value?.trim() ? value : null;
  } catch { return null; }
}

/** 저장된 지난 달 기록 → 회고 화면. 예전 방식 기록은 숫자를 비운다. */
export function archivedView(chapter: ArchivedChapter): WrappedView {
  const legacy = isLegacyChapter(chapter);
  const yearLabel = `${chapter.chapterId.slice(0, 4)}년 ${chapter.monthLabel}`;
  const basis = chapter.quantityDate ? `${koreanDayLabel(chapter.quantityDate)} 보유 수량 기준` : '저장 당시 보유 수량 기준';
  return {
    mode: 'archived',
    monthLabel: chapter.monthLabel,
    coverTitle: '지난 달 돌아보기',
    coverCaption: `${yearLabel}의 기록`,
    change: legacy || !Number.isFinite(chapter.totalPctReturn) ? null : {
      amountKrw: chapter.totalAbsReturn,
      pct: chapter.totalPctReturn,
      basis,
      coverage: chapter.coverage ? coverageNote(chapter.coverage.covered, chapter.coverage.total) : null,
    },
    mover: !legacy && chapter.championSymbol && chapter.championPctReturn !== null && Number.isFinite(chapter.championPctReturn)
      ? { symbol: chapter.championSymbol, pct: chapter.championPctReturn } : null,
    bestDay: !legacy && chapter.bestDayDate && chapter.bestDayPctChange !== null && Number.isFinite(chapter.bestDayPctChange)
      ? { date: chapter.bestDayDate, pct: chapter.bestDayPctChange, amountKrw: null } : null,
    memo: { title: '메모를 남긴 날', value: chapter.memoStreak, caption: `이 달 남긴 메모 ${chapter.notesCount}개` },
    keyword: chapter.keyword?.trim() ? chapter.keyword : readKeyword(chapter.chapterId),
  };
}

export default function MonthlyWrapped({ isOpen, onClose, chapterId }: Props) {
  const { stocks, macroData, rawCandles, currency, dailySnapshots } = usePortfolioStore();
  const [slideIdx, setSlideIdx] = useState(0);
  const liveTime = useMemo(() => computeChapterTime(), []);
  const wantsArchive = !!chapterId && chapterId !== liveTime.chapterId;
  // 사용자가 연 뒤에만 그려지는 화면이라(서버 렌더 없음) 처음부터 저장 기록을 읽는다.
  const [archived, setArchived] = useState<ArchivedChapter[] | null>(() => (wantsArchive ? loadChapters() : null));

  // 지난 달은 저장된 기록을 읽는다. 앱이 그 기록을 다시 계산하면 열린 화면도 따라 바뀐다.
  useEffect(() => {
    if (!wantsArchive) return;
    const refresh = () => setArchived(loadChapters());
    const unsubscribe = subscribeChapters(refresh);
    const frame = requestAnimationFrame(refresh);
    return () => { cancelAnimationFrame(frame); unsubscribe(); };
  }, [wantsArchive]);

  const view = useMemo((): WrappedView | null => {
    if (wantsArchive) {
      const chapter = archived?.find(item => item.chapterId === chapterId);
      return chapter ? archivedView(chapter) : null;
    }
    const stats = buildChapterStats({ stocks, macroData, rawCandles, snapshots: dailySnapshots });
    if (!stats) return null;
    return {
      mode: 'live',
      monthLabel: liveTime.monthLabel,
      coverTitle: '이번 달 돌아보기',
      coverCaption: `${liveTime.dayOfMonth}일째의 회고`,
      change: {
        amountKrw: stats.totalAbsReturn,
        pct: stats.totalPctReturn,
        basis: stats.sample ? '샘플 종목 수량 기준' : '지금 보유 수량 기준',
        coverage: coverageNote(stats.coveredCount, stats.holdingCount),
      },
      mover: stats.champion ? { symbol: stats.champion.symbol, pct: stats.champion.pctReturn } : null,
      bestDay: stats.bestDay ? { date: stats.bestDay.date, pct: stats.bestDay.pctChange, amountKrw: stats.bestDay.absChange } : null,
      memo: { title: '연속으로 메모한 날', value: stats.memoStreak, caption: `이번 달 남긴 메모 ${stats.notesThisMonth}개` },
      keyword: readKeyword(liveTime.chapterId),
    };
  }, [wantsArchive, archived, chapterId, stocks, macroData, rawCandles, dailySnapshots, liveTime]);

  const slideCount = view ? 4 + Number(Boolean(view.mover)) + Number(Boolean(view.bestDay)) : 0;

  // ESC로 닫기
  useEffect(() => {
    if (!isOpen || slideCount === 0) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setSlideIdx(i => Math.min(i + 1, slideCount - 1));
      if (e.key === 'ArrowLeft') setSlideIdx(i => Math.max(i - 1, 0));
    };
    document.addEventListener('keydown', handler);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handler);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, onClose, slideCount]);

  // 모달 닫혀있거나 데이터 없으면 렌더 안 함
  if (!isOpen || !view) return null;

  const usdKrw = resolveUsdKrw(macroData);
  const fmt = (krw: number) => formatDisplayAmount(krw, currency, usdKrw);
  const change = view.change;
  const isGain = (change?.amountKrw ?? 0) >= 0;
  const signedPct = (value: number, digits: number) => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}%`;

  // 공유 텍스트 — 화면과 같은 이름표를 쓴다.
  const shareText = [
    `${view.monthLabel} 투자 돌아보기`,
    change ? `${view.monthLabel} 주가 변화 ${signedPct(change.pct, 2)} (${change.basis})` : '',
    view.mover ? `${moverLabel(view.mover.pct)}: ${stockDisplayName(view.mover.symbol)} ${signedPct(view.mover.pct, 1)}` : '',
    `${view.memo.title} ${view.memo.value}일`,
  ].filter(Boolean).join('\n');

  const label = (text: string) => (
    <div style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.75)', letterSpacing: 0.6 }}>{text}</div>
  );
  const note = (text: string) => (
    <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 10, lineHeight: 1.5, wordBreak: 'keep-all' }}>{text}</div>
  );

  // 슬라이드 정의
  const slides: Slide[] = [
    {
      id: 'cover',
      bgGradient: 'var(--brand-gradient)',
      content: (
        <>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'rgba(255,255,255,0.7)', letterSpacing: 1 }}>
            {view.coverTitle}
          </div>
          <div style={{ fontSize: 48, fontWeight: 800, color: '#FFFFFF', marginTop: 8, letterSpacing: '-0.02em' }}>
            {view.monthLabel}
          </div>
          <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.85)', marginTop: 12 }}>
            {view.coverCaption}
          </div>
        </>
      ),
    },
    {
      id: 'change',
      bgGradient: !change || change.amountKrw === 0 ? 'var(--brand-gradient)' : isGain
        ? 'linear-gradient(135deg, #EF4452 0%, #B71C1C 100%)'
        : 'linear-gradient(135deg, #3182F6 0%, #0D47A1 100%)',
      content: change ? (
        <>
          {label(`${view.monthLabel} 주가 변화`)}
          <div style={{
            fontSize: 'clamp(30px, 10vw, 52px)', fontWeight: 800, color: '#FFFFFF',
            marginTop: 8, letterSpacing: '-0.03em', lineHeight: 1.15,
            fontVariantNumeric: 'tabular-nums', wordBreak: 'keep-all',
          }}>
            {change.amountKrw > 0 ? '+' : change.amountKrw < 0 ? '-' : ''}{fmt(change.amountKrw)}
          </div>
          <div style={{
            fontSize: 22, fontWeight: 700, color: 'rgba(255,255,255,0.9)',
            marginTop: 6, fontFamily: "'SF Mono', monospace",
          }}>
            {signedPct(change.pct, 2)}
          </div>
          {note(`${change.basis}${change.coverage ? ` · ${change.coverage}` : ''}. 사고판 내역과 입출금은 반영하지 않아요.`)}
        </>
      ) : (
        <>
          {label(`${view.monthLabel} 주가 변화`)}
          <div style={{ fontSize: 22, fontWeight: 800, color: '#FFFFFF', marginTop: 14, lineHeight: 1.5, wordBreak: 'keep-all' }}>
            예전 방식으로 계산한 기록이에요
          </div>
          {note('지금 기준으로 다시 계산할 자료가 없어 숫자는 보여드리지 않아요.')}
        </>
      ),
    },
    view.mover ? {
      id: 'mover',
      bgGradient: 'var(--brand-gradient)',
      content: (
        <>
          {label(`${view.mode === 'live' ? '이번 달' : '이 달'} ${moverLabel(view.mover.pct)}`)}
          <div style={{ fontSize: 40, fontWeight: 800, color: '#FFFFFF', marginTop: 8, wordBreak: 'keep-all' }}>
            {stockDisplayName(view.mover.symbol)}
          </div>
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.85)', marginTop: 4 }}>
            {view.mover.symbol}
          </div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#FFFFFF', marginTop: 16, fontFamily: "'SF Mono', monospace" }}>
            {signedPct(view.mover.pct, 2)}
          </div>
          {note('그 달 주가만 비교한 변화예요.')}
        </>
      ),
    } : null,
    view.bestDay ? {
      id: 'bestDay',
      bgGradient: 'var(--brand-gradient)',
      content: (
        <>
          {label(view.bestDay.pct < 0 ? '기록 중 평가금액이 가장 적게 줄어든 날' : '기록 중 평가금액이 가장 많이 늘어난 날')}
          <div style={{ fontSize: 32, fontWeight: 800, color: '#FFFFFF', marginTop: 12, fontFamily: "'SF Mono', monospace" }}>
            {koreanDayLabel(view.bestDay.date)}
          </div>
          <div style={{ fontSize: 36, fontWeight: 800, color: '#FFFFFF', marginTop: 16, fontFamily: "'SF Mono', monospace" }}>
            {signedPct(view.bestDay.pct, 2)}
          </div>
          {view.bestDay.amountKrw !== null && (
            <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.85)', marginTop: 8 }}>
              {view.bestDay.amountKrw >= 0 ? '+' : '-'}{fmt(view.bestDay.amountKrw)}
            </div>
          )}
          {note('앞뒤 기록의 보유 종목과 수량이 같은 날끼리만 비교했어요.')}
        </>
      ),
    } : null,
    {
      id: 'memo',
      bgGradient: 'var(--brand-gradient)',
      content: (
        <>
          {label(view.memo.title)}
          <div style={{ fontSize: 64, fontWeight: 800, color: '#FFFFFF', marginTop: 12, fontFamily: "'SF Mono', monospace" }}>
            {view.memo.value}일
          </div>
          <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.85)', marginTop: 8 }}>
            {view.memo.caption}
          </div>
        </>
      ),
    },
    {
      id: 'wrap',
      bgGradient: 'var(--brand-gradient)',
      content: (
        <>
          {label(`${view.monthLabel} 투자 돌아보기`)}
          {view.keyword && (
            <div style={{ fontSize: 24, fontWeight: 800, color: '#FFFFFF', marginTop: 16, fontStyle: 'italic' }}>
              「{view.keyword}」
            </div>
          )}
          <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.7)', marginTop: 24, lineHeight: 1.5 }}>
            {view.mode === 'live' ? '이번 달 내 투자는 어땠나요?' : '이 달 내 투자는 어땠나요?'}<br/>
            기록을 보며 달라진 점을 살펴보세요.
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (navigator.share) {
                navigator.share({ text: shareText }).catch(() => {});
              } else if (navigator.clipboard) {
                navigator.clipboard.writeText(shareText).catch(() => {});
              }
            }}
            style={{
              marginTop: 32, padding: '12px 28px', minHeight: 44,
              borderRadius: 24, fontSize: 13, fontWeight: 700,
              background: '#FFFFFF', color: '#111827',
              border: 'none', cursor: 'pointer',
            }}
          >
            카톡으로 공유 →
          </button>
        </>
      ),
    },
  ].filter(Boolean) as Slide[];

  const slide = slides[Math.min(slideIdx, slides.length - 1)];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${view.monthLabel} 회고`}
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(0,0,0,0.92)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
        animation: 'wrapped-fade-in 0.25s ease',
      }}
    >
      <style>{`
        @keyframes wrapped-fade-in { from { opacity: 0; } to { opacity: 1; } }
        @keyframes wrapped-slide-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>

      {/* 슬라이드 카드 */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          // 클릭으로 다음 슬라이드 진행
          if (slideIdx < slides.length - 1) setSlideIdx(slideIdx + 1);
        }}
        style={{
          position: 'relative',
          width: '100%', maxWidth: 420, aspectRatio: '9 / 16',
          maxHeight: '92vh',
          borderRadius: 20,
          background: slide.bgGradient,
          padding: '40px 32px',
          display: 'flex', flexDirection: 'column', justifyContent: 'center',
          textAlign: 'center',
          cursor: slideIdx < slides.length - 1 ? 'pointer' : 'default',
          overflow: 'hidden',
          animation: 'wrapped-slide-in 0.3s ease',
        }}
        key={slideIdx}
      >
        {/* 진행 바 (Stories 스타일) */}
        <div style={{
          position: 'absolute', top: 12, left: 12, right: 12,
          display: 'flex', gap: 4,
        }}>
          {slides.map((_, i) => (
            <div
              key={i}
              style={{
                flex: 1, height: 3, borderRadius: 2,
                background: i <= slideIdx ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.25)',
                transition: 'background 0.2s',
              }}
            />
          ))}
        </div>

        {/* 닫기 X */}
        <button
          onClick={(e) => { e.stopPropagation(); onClose(); }}
          aria-label="회고 닫기"
          style={{
            position: 'absolute', top: 22, right: 16,
            width: 44, height: 44, borderRadius: '50%',
            background: 'rgba(0,0,0,0.2)',
            border: 'none', color: '#FFFFFF',
            fontSize: 16, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          ✕
        </button>

        {/* 슬라이드 내용 */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
          {slide.content}
        </div>

        {/* 슬라이드 진행 힌트 */}
        {slideIdx < slides.length - 1 && (
          <div style={{
            position: 'absolute', bottom: 16, left: 0, right: 0,
            textAlign: 'center', fontSize: 10, color: 'rgba(255,255,255,0.6)',
          }}>
            탭해서 다음 →
          </div>
        )}
      </div>
    </div>
  );
}

interface Slide {
  id: string;
  bgGradient: string;
  content: React.ReactNode;
}

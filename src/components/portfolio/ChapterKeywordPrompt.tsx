'use client';

import { useEffect, useState, useRef } from 'react';
import { computeChapterTime } from '@/utils/monthlyChapter';
import { usePortfolioStore } from '@/store/portfolioStore';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useModalViewport } from '@/hooks/useModalViewport';
import { canShowAutomaticPrompt } from '@/lib/automaticPrompt';
import { useMarketWatch } from '@/hooks/useMarketWatch';

/**
 * Chapter Keyword Prompt — 매월 1~3일 첫 진입 시 한 번 노출.
 *
 * 사용자에게 "이번 달의 키워드는?" 한 줄 입력 요청.
 * 입력값은 localStorage solb_chapter_keyword_{YYYY-MM}에 저장.
 * 회고 모달(Wrapped)과 책장(ChapterShelf)에서 표시.
 *
 * 한 번 입력하거나 "건너뛰기"하면 그 달은 다시 안 뜸.
 */
const SEEN_KEY = 'solb_chapter_keyword_prompted';

export default function ChapterKeywordPrompt() {
  const hasHoldings = usePortfolioStore(state => state.stocks.investing.some(stock => !stock.demo));
  const { loading: checkingMarket } = useMarketWatch();
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [chapterId, setChapterId] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  useModalViewport(open, viewportRef);

  useEffect(() => {
    if (!hasHoldings || checkingMarket) return;
    try {
      const time = computeChapterTime();
      // 1~3일이 아니거나 이미 키워드 있거나 이미 prompted한 챕터면 skip
      if (time.dayOfMonth > 3) return;
      const existing = localStorage.getItem(`solb_chapter_keyword_${time.chapterId}`);
      if (existing) return;
      const seenList = (localStorage.getItem(SEEN_KEY) || '').split(',');
      if (seenList.includes(time.chapterId)) return;
      // 진입 후 약간 딜레이 — 다른 모달과 충돌 방지
      const timer = setTimeout(() => {
        // Never interrupt an in-progress search, editor, tour or keyboard input.
        if (!canShowAutomaticPrompt()) return;
        setChapterId(time.chapterId);
        setOpen(true);
      }, 1200);
      return () => clearTimeout(timer);
    } catch { /* ignore */ }
  }, [hasHoldings, checkingMarket]);

  const handleSave = () => {
    if (!chapterId) return;
    try {
      const trimmed = keyword.trim();
      if (trimmed) {
        localStorage.setItem(`solb_chapter_keyword_${chapterId}`, trimmed);
      }
      // prompted 표시 (저장 또는 스킵 모두)
      const seenList = (localStorage.getItem(SEEN_KEY) || '').split(',').filter(Boolean);
      if (!seenList.includes(chapterId)) {
        seenList.push(chapterId);
        localStorage.setItem(SEEN_KEY, seenList.join(','));
      }
    } catch { /* ignore */ }
    setOpen(false);
  };

  const handleSkip = () => {
    if (!chapterId) return;
    try {
      const seenList = (localStorage.getItem(SEEN_KEY) || '').split(',').filter(Boolean);
      if (!seenList.includes(chapterId)) {
        seenList.push(chapterId);
        localStorage.setItem(SEEN_KEY, seenList.join(','));
      }
    } catch { /* ignore */ }
    setOpen(false);
  };

  useFocusTrap(open, dialogRef, handleSkip);
  if (!open) return null;

  // 이번 달 라벨
  const now = new Date();
  const monthLabel = now.toLocaleDateString('ko-KR', { month: 'long' });

  return (
    <div
      ref={viewportRef}
      style={{
        position: 'fixed', left: 0, right: 0,
        top: 'calc(100dvh - var(--modal-viewport-height) - var(--modal-viewport-bottom))',
        height: 'var(--modal-viewport-height)', zIndex: 9998,
        background: 'rgba(0,0,0,0.55)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16,
        animation: 'keyword-fade 0.25s ease',
      }}
    >
      <style>{`
        @keyframes keyword-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes keyword-slide { from { transform: translateY(12px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
      `}</style>

      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="이번 달 투자 키워드" tabIndex={-1} style={{
        background: 'var(--surface, #FFFFFF)',
        borderRadius: 20,
        padding: '28px 24px',
        width: '100%', maxWidth: 380,
        maxHeight: 'calc(var(--modal-viewport-height, 100dvh) - 32px)', overflowY: 'auto',
        boxShadow: '0 12px 40px rgba(0,0,0,0.16)',
        animation: 'keyword-slide 0.3s ease',
      }}>
        {/* 헤더 */}
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>📖</div>
          <div style={{
            fontSize: 11, fontWeight: 700,
            color: 'var(--text-tertiary, #B0B8C1)',
            letterSpacing: 0.5,
          }}>
            NEW CHAPTER
          </div>
          <div style={{
            fontSize: 18, fontWeight: 800,
            color: 'var(--text-primary, #191F28)',
            marginTop: 4,
          }}>
            {monthLabel} 챕터 시작
          </div>
          <div style={{
            fontSize: 12, color: 'var(--text-secondary, #4E5968)',
            marginTop: 8, lineHeight: 1.5,
          }}>
            이번 달의 한 줄 키워드를 적어보세요. 월말 회고에서 다시 만나요.
          </div>
        </div>

        {/* 입력 */}
        <input
          type="text"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value.slice(0, 24))}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); }}
          placeholder="예: 분할 매수의 달 / 손절 연습"
          style={{
            width: '100%',
            padding: '12px 14px',
            borderRadius: 12,
            border: '1.5px solid var(--border-light, #F2F4F6)',
            background: 'var(--bg-subtle, #F8F9FA)',
            fontSize: 14, fontWeight: 600,
            color: 'var(--text-primary, #191F28)',
            outline: 'none',
            boxSizing: 'border-box',
            textAlign: 'center',
          }}
          maxLength={24}
        />
        <div style={{
          fontSize: 10, color: 'var(--text-tertiary, #B0B8C1)',
          textAlign: 'right', marginTop: 4,
        }}>
          {keyword.length}/24
        </div>

        {/* 버튼 */}
        <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          <button
            data-dialog-initial-focus
            onClick={handleSkip}
            style={{
              flex: 1,
              padding: '12px 0',
              borderRadius: 10,
              fontSize: 13, fontWeight: 600,
              color: 'var(--text-secondary, #8B95A1)',
              background: 'var(--bg-subtle, #F8F9FA)',
              border: 'none', cursor: 'pointer',
            }}
          >
            건너뛰기
          </button>
          <button
            onClick={handleSave}
            disabled={!keyword.trim()}
            style={{
              flex: 2,
              padding: '12px 0',
              borderRadius: 10,
              fontSize: 13, fontWeight: 700,
              color: '#FFFFFF',
              background: keyword.trim()
                ? 'linear-gradient(135deg, #AF52DE 0%, #3182F6 100%)'
                : 'var(--text-tertiary, #B0B8C1)',
              border: 'none',
              cursor: keyword.trim() ? 'pointer' : 'default',
              transition: 'background 0.2s',
            }}
          >
            챕터 시작 →
          </button>
        </div>
      </div>
    </div>
  );
}

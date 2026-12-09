'use client';

import { useMemo, useState } from 'react';
import { usePortfolioStore } from '@/store/portfolioStore';
import { formatDisplayAmount, resolveUsdKrw } from '@/utils/koreanNumber';
import {
  computeChapterTime,
  buildChapterStats,
  buildTodayLine,
  buildChapterRecap,
  coverageNote,
  moverLabel,
  stockDisplayName,
} from '@/utils/monthlyChapter';

/**
 * Monthly Chapter — 30일 시즌으로 작동하는 투자 일지 척추 카드.
 *
 * 전문가 회의 결론:
 * - 매일 노출되어도 hedonic adaptation 안 일어나도록 P1~P4 신선도 엔진
 * - D-카운트다운 + 진행 바 (목표 근접 효과)
 * - 이번 달 가격 변화 + 어제 마감 대비 델타 (같은 계산, 매일 갱신)
 *   숫자는 '지금 보유 수량 기준 주가 변화' 하나다. 평가손익(매수가 대비)과 섞지 않는다.
 * - 챔피언 + Streak + 주별 씬 (Phase 2)
 * - 클릭 시 풀스크린 회고 (Phase 3)
 *
 * "한 달이라는 단위가 매일 의미 있는 살아있는 시즌"
 */
interface Props {
  /** 풀스크린 회고(Wrapped) 열기 핸들러 — Phase 3 연결 */
  onOpenWrapped?: () => void;
  /** 지난달 회고(ChapterShelf) 진입 — 새 달 첫 7일에만 노출 */
  onOpenPreviousChapter?: () => void;
}

export default function MonthlyChapter({ onOpenWrapped, onOpenPreviousChapter }: Props = {}) {
  const { stocks, macroData, rawCandles, currency, dailySnapshots } = usePortfolioStore();
  const [hovered, setHovered] = useState(false);

  const data = useMemo(() => {
    const time = computeChapterTime();
    const stats = buildChapterStats({
      stocks, macroData, rawCandles, snapshots: dailySnapshots,
    });
    if (!stats) return null;
    const todayLine = buildTodayLine({ time, stats });
    // P1-3 — D-7 카운트다운 시점부터 회고 미리보기 자동 생성
    const recap = time.isFinalWeek ? buildChapterRecap(stats, time) : null;
    return { time, stats, todayLine, recap };
  }, [stocks, macroData, rawCandles, dailySnapshots]);

  if (!data) return null;
  const { time, stats, todayLine, recap } = data;

  const usdKrw = resolveUsdKrw(macroData);
  const isGain = stats.totalAbsReturn >= 0;
  const coverageText = coverageNote(stats.coveredCount, stats.holdingCount);
  const fmt = (krw: number) => formatDisplayAmount(krw, currency, usdKrw);

  // 어제 장 마감 대비 델타 (같은 계산·같은 종목일 때만)
  const deltaPct = stats.prevTotalPctReturn !== null
    ? stats.totalPctReturn - stats.prevTotalPctReturn
    : null;

  // Phase별 톤 — closing(말일 5일 전~)에만 강조 톤
  const isHighlight = time.phase === 'closing';

  // 주별 씬 — 이번 달 진행 상태 (1~4주차)
  const weekProgress = time.dayOfMonth / 7;
  const weeks = [
    { num: 1, status: weekProgress >= 1 ? 'done' : weekProgress >= 0 ? 'active' : 'pending' },
    { num: 2, status: weekProgress >= 2 ? 'done' : weekProgress >= 1 ? 'active' : 'pending' },
    { num: 3, status: weekProgress >= 3 ? 'done' : weekProgress >= 2 ? 'active' : 'pending' },
    { num: 4, status: weekProgress >= 4 ? 'done' : weekProgress >= 3 ? 'active' : 'pending' },
  ];

  return (
    <div
      onClick={onOpenWrapped}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      role={onOpenWrapped ? 'button' : undefined}
      tabIndex={onOpenWrapped ? 0 : undefined}
      style={{
        marginBottom: 0,
        padding: '20px 18px',
        borderRadius: 16,
        cursor: onOpenWrapped ? 'pointer' : 'default',
        background: isHighlight
          ? (isGain
            ? 'linear-gradient(135deg, var(--color-gain-bg, rgba(239,68,82,0.06)) 0%, rgba(175,82,222,0.05) 100%)'
            : 'linear-gradient(135deg, var(--color-loss-bg, rgba(49,130,246,0.06)) 0%, rgba(175,82,222,0.05) 100%)')
          : 'var(--surface, #FFFFFF)',
        border: `1px solid ${isHighlight ? 'rgba(175,82,222,0.18)' : 'var(--border-light, #F2F4F6)'}`,
        boxShadow: hovered && onOpenWrapped ? '0 4px 12px rgba(0,0,0,0.06)' : 'none',
        transition: 'box-shadow 0.18s ease',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* 헤더 — 챕터명 + D-카운트다운 + 진행바 */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        marginBottom: 6,
      }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary, #B0B8C1)', letterSpacing: 0.5 }}>
            이번 달 기록
          </span>
          <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary, #191F28)' }}>
            {time.monthLabel}
          </span>
        </div>
        <span style={{
          fontSize: 11, fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
          color: time.isFinalWeek
            ? '#fff'
            : 'var(--text-tertiary, #B0B8C1)',
          padding: '3px 10px', borderRadius: 10,
          background: time.isFinalWeek
            ? (time.daysRemaining === 0 ? '#EF4452' : time.daysRemaining <= 3 ? '#FF9500' : '#3182F6')
            : 'var(--bg-subtle, #F2F4F6)',
          animation: time.daysRemaining <= 3 && time.daysRemaining > 0 ? 'pulse 2s ease-in-out infinite' : undefined,
        }}>
          {time.daysRemaining === 0 ? '🎬 오늘 마감' : `D-${time.daysRemaining}`}
        </span>
      </div>

      {/* 진행 바 */}
      <div style={{
        height: 4, borderRadius: 2,
        background: 'var(--bg-subtle, #F2F4F6)',
        overflow: 'hidden', marginBottom: 14,
      }}>
        <div style={{
          height: '100%',
          width: `${Math.min(time.progress * 100, 100)}%`,
          background: isHighlight
            ? 'linear-gradient(90deg, #AF52DE 0%, #3182F6 100%)'
            : 'var(--text-tertiary, #B0B8C1)',
          transition: 'width 0.4s ease',
        }} />
      </div>

      {/* P1-3 — D-7 회고 미리보기 (월말 카운트다운 강화) */}
      {recap && (
        <div style={{
          marginBottom: 14,
          padding: '12px 14px',
          borderRadius: 12,
          // 한국 손익 색 관례: 오르면 빨강, 내리면 파랑(테마 토큰).
          background: recap.tone === 'gain'
            ? 'var(--color-gain-bg, rgba(239,68,82,0.06))'
            : recap.tone === 'loss'
              ? 'var(--color-loss-bg, rgba(49,130,246,0.06))'
              : 'var(--bg-subtle, #F8F9FA)',
          border: '1px solid var(--border-light, #F2F4F6)',
          display: 'flex', flexDirection: 'column', gap: 8,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 18 }}>{recap.emoji}</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #191F28)', lineHeight: 1.4 }}>
              {recap.headline}
            </span>
          </div>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {recap.bullets.slice(0, 5).map((b, i) => (
              <li key={i} style={{ fontSize: 12, color: 'var(--text-secondary, #4E5968)', lineHeight: 1.55 }}>
                · {b}
              </li>
            ))}
          </ul>
          <div style={{ fontSize: 10, color: 'var(--text-tertiary, #B0B8C1)', marginTop: 2 }}>
            {time.daysRemaining === 0 ? '오늘이 챕터 마지막 날 — 회고를 마무리해보세요' : `${time.daysRemaining}일 후 챕터가 마감돼요`}
          </div>
        </div>
      )}

      {/* 이번 달 가격 변화 — 무엇을 잰 숫자인지 먼저 밝힌다 */}
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', marginBottom: 4, wordBreak: 'keep-all' }}>
        {time.monthLabel} 주가 변화 · {stats.sample ? '샘플 종목 수량 기준' : '지금 보유 수량 기준'}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: coverageText ? 4 : 12 }}>
        <span className="tabular-nums" style={{
          fontSize: 32, fontWeight: 800,
          color: isGain ? 'var(--color-gain, #EF4452)' : 'var(--color-loss, #3182F6)',
          fontVariantNumeric: 'tabular-nums',
          letterSpacing: '-0.02em', lineHeight: 1,
        }}>
          {isGain ? '+' : '-'}{fmt(stats.totalAbsReturn)}
        </span>
        <span className="tabular-nums" style={{
          fontSize: 14, fontWeight: 700,
          color: isGain ? 'var(--color-gain, #EF4452)' : 'var(--color-loss, #3182F6)',
          fontVariantNumeric: 'tabular-nums',
        }}>
          ({isGain ? '+' : ''}{stats.totalPctReturn.toFixed(2)}%)
        </span>
        {deltaPct !== null && Math.abs(deltaPct) >= 0.05 && (
          <span style={{
            fontSize: 11, fontWeight: 600,
            color: 'var(--text-tertiary, #B0B8C1)',
            fontVariantNumeric: 'tabular-nums',
          }}>
            {deltaPct >= 0 ? '↑' : '↓'} 어제 마감보다 {deltaPct >= 0 ? '+' : ''}{deltaPct.toFixed(2)}%p
          </span>
        )}
      </div>
      {coverageText && (
        <div style={{ fontSize: 11, color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 12 }}>
          {coverageText} · 시세 기록이 있는 종목만 계산했어요
        </div>
      )}

      {/* 오늘의 한 줄 — P1~P4 신선도 엔진 */}
      <div style={{
        padding: '10px 12px',
        borderRadius: 10,
        background: 'var(--bg-subtle, #F8F9FA)',
        fontSize: 12, lineHeight: 1.5, fontWeight: 600,
        color: 'var(--text-primary, #191F28)',
        marginBottom: 14,
      }}>
        {todayLine.emoji && <span style={{ marginRight: 6 }}>{todayLine.emoji}</span>}
        {todayLine.text}
      </div>

      {/* Phase 2: Streak + 챔피언 */}
      <div style={{
        display: 'flex', gap: 12, marginBottom: 14, flexWrap: 'wrap',
      }}>
        {/* Streak */}
        <div style={{
          flex: '1 1 130px', minWidth: 130,
          padding: '8px 10px', borderRadius: 10,
          background: 'var(--bg-subtle, #F8F9FA)',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          <span style={{ fontSize: 16 }}>🔥</span>
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-tertiary, #B0B8C1)', fontWeight: 600 }}>
              연속으로 메모한 날
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {stats.memoStreak}일
            </div>
          </div>
        </div>

        {/* 챔피언 */}
        {stats.champion && (
          <div style={{
            flex: '1 1 130px', minWidth: 130,
            padding: '8px 10px', borderRadius: 10,
            background: 'var(--bg-subtle, #F8F9FA)',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span style={{ fontSize: 16 }}>🏆</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 10, color: 'var(--text-tertiary, #B0B8C1)', fontWeight: 600 }}>
                이번 달 {moverLabel(stats.champion.pctReturn)}
              </div>
              <div className="tabular-nums" style={{
                fontSize: 12, fontWeight: 700,
                color: stats.champion.pctReturn >= 0
                  ? 'var(--color-gain, #EF4452)'
                  : 'var(--color-loss, #3182F6)',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}>
                {stockDisplayName(stats.champion.symbol)} {stats.champion.pctReturn >= 0 ? '+' : ''}{stats.champion.pctReturn.toFixed(1)}%
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 주별 씬 (스토리보드 메타포) */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
        {weeks.map(w => (
          <div
            key={w.num}
            style={{
              flex: 1,
              padding: '6px 4px',
              borderRadius: 6,
              background: w.status === 'done'
                ? 'var(--text-primary, #191F28)'
                : w.status === 'active'
                ? 'rgba(49,130,246,0.15)'
                : 'var(--bg-subtle, #F2F4F6)',
              color: w.status === 'done' ? 'var(--pill-active-fg, #FFFFFF)' : w.status === 'active' ? 'var(--text-body)' : 'var(--text-tertiary, #B0B8C1)',
              fontSize: 9, fontWeight: 700, textAlign: 'center',
              letterSpacing: 0.4,
            }}
          >
            {w.num}주차 {w.status === 'done' ? '✓' : w.status === 'active' ? '●' : ''}
          </div>
        ))}
      </div>

      {/* 새 달 첫 7일 — 지난달 회고 진입 CTA (recap window 폐지 후 보완 진입점) */}
      {time.isFreshMonth && onOpenPreviousChapter && (
        <button
          onClick={(e) => { e.stopPropagation(); onOpenPreviousChapter(); }}
          style={{
            marginTop: 10, width: '100%',
            padding: '8px 12px', borderRadius: 10,
            background: 'rgba(175,82,222,0.06)',
            border: '1px solid rgba(175,82,222,0.18)',
            cursor: 'pointer',
            fontSize: 12, fontWeight: 600,
            color: '#AF52DE',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          }}
        >
          <span>📖 지난달 회고 보기</span>
          <span style={{ fontSize: 14 }}>›</span>
        </button>
      )}

      {/* 풀스크린 회고 진입 힌트 (Phase 3) */}
      {onOpenWrapped && (
        <div style={{
          marginTop: 10,
          fontSize: 11,
          // Full-strength text: the old 0.6 opacity on 10px text measured 2.35:1 (2026-12-09 audit).
          color: hovered ? 'var(--text-primary)' : 'var(--text-secondary)',
          textAlign: 'right',
          transition: 'color 0.18s',
        }}>
          전체 회고 보기 →
        </div>
      )}
    </div>
  );
}

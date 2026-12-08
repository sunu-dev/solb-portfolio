'use client';

import { useMemo } from 'react';
import readingUI from '../ui/ReadingUI.module.css';
import { usePortfolioStore } from '@/store/portfolioStore';
import { useAuth } from '@/hooks/useAuth';
import { AVAILABLE_BADGE_TIERS, AVAILABLE_BADGES } from '@/config/badges';
import { checkUnlockedBadges } from '@/utils/badgeChecker';
import { badgeHoldingProgress } from '@/utils/badgeProgress';

export default function BadgeSection({ compact = false }: { compact?: boolean }) {
  const { stocks, macroData } = usePortfolioStore();
  const { user, loading } = useAuth();
  const loggedIn = !!user;

  const unlocked = useMemo(() => {
    // 샘플은 빼고, 손익은 홈과 같은 규칙으로 계산한다(badgeProgress.ts).
    const { totalStocks, profitCount, allProfit, targetHit } = badgeHoldingProgress(stocks, macroData);

    // streak + AI 사용횟수 localStorage에서 읽기
    let streak = 0;
    let aiUsageCount = 0;
    try {
      const raw = localStorage.getItem('solb_streak');
      if (raw) streak = JSON.parse(raw).count || 0;
    } catch { /* ignore */ }
    try {
      aiUsageCount = parseInt(localStorage.getItem('solb_ai_usage') || '0', 10) || 0;
    } catch { /* ignore */ }

    return checkUnlockedBadges({
      totalStocks,
      streak,
      aiUsageCount,
      mentorUsed: new Set(),
      profitCount,
      allProfit,
      targetHit,
      rainLight: false,
      loggedIn,
    }).filter(badge => AVAILABLE_BADGES.some(available => available.id === badge.id));
  }, [stocks, macroData, loggedIn]);

  const unlockedIds = new Set(unlocked.map(b => b.id));

  // Badges belong to an account; before login show one plain line instead of a count.
  if (loading) return null;
  if (!loggedIn) {
    const note = <p style={{ margin: compact ? 0 : '16px 0 0', color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.6 }}>로그인하면 뱃지를 모을 수 있어요.</p>;
    return compact ? <div style={{ marginTop: 24, paddingTop: 12, borderTop: '1px solid var(--border-light)' }}>{note}</div> : note;
  }

  const contents = (
    <div style={{ marginTop: compact ? 8 : 24 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary, #191F28)', marginBottom: 4 }}>
        내 뱃지
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 16 }}>
        {unlocked.length}/{AVAILABLE_BADGES.length}개 달성
      </div>

      {AVAILABLE_BADGE_TIERS.map(tier => (
        <div key={tier.tier} style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-body)', marginBottom: 8 }}>
            {tier.tier} · {tier.label}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {tier.badges.map(badge => {
              const isUnlocked = unlockedIds.has(badge.id);
              return (
                <div
                  key={badge.id}
                  aria-label={`${badge.name} · ${isUnlocked ? '달성' : '미달성'}`}
                  title={badge.condition}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: isUnlocked ? `${badge.color}12` : 'var(--bg-subtle, #F2F4F6)',
                    border: '1px solid var(--border-light)',
                    fontSize: 12,
                  }}
                >
                  <span aria-hidden="true" style={{ fontSize: 14 }}>{badge.icon}</span>
                  <span style={{ fontWeight: isUnlocked ? 600 : 400, color: 'var(--text-body)' }}>
                    {badge.name}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
  return compact ? <details style={{ marginTop: 24, paddingTop: 12, borderTop: '1px solid var(--border-light)' }}>
    <summary className={readingUI.disclosure}>내 뱃지 보기 · {unlocked.length}개</summary>
    {contents}
  </details> : contents;
}

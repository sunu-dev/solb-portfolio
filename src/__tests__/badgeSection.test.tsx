import { beforeEach, describe, expect, it, vi } from 'vitest';
const auth = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, loading: false }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
import { renderToStaticMarkup } from 'react-dom/server';
import BadgeSection from '@/components/portfolio/BadgeSection';
import { AVAILABLE_BADGES } from '@/config/badges';

beforeEach(() => { auth.user = { id: 'u1' }; auth.loading = false; });

describe('available badge display', () => {
  it.each([false, true])('keeps unavailable achievements out of names and counts (compact=%s)', compact => {
    const html = renderToStaticMarkup(<BadgeSection compact={compact} />);
    expect(html).not.toContain('멘토 마스터');
    expect(html).not.toContain('비광');
    expect(html).not.toContain('전설');
    expect(html).toContain(`/${AVAILABLE_BADGES.length}개 달성`);
    expect(AVAILABLE_BADGES).toHaveLength(12);
    for (const badge of AVAILABLE_BADGES) expect(html).toContain(badge.name);
  });

  it.each([false, true])('shows visitors a login note instead of a badge count (compact=%s)', compact => {
    auth.user = null;
    const html = renderToStaticMarkup(<BadgeSection compact={compact} />);
    expect(html).toContain('로그인하면 뱃지를 모을 수 있어요');
    expect(html).not.toContain('내 뱃지 보기');
    expect(html).not.toContain('개 달성');
  });

  it('renders nothing while the login state is loading', () => {
    auth.user = null; auth.loading = true;
    expect(renderToStaticMarkup(<BadgeSection compact />)).toBe('');
  });
});

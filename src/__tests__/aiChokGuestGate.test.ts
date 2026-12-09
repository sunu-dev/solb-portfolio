import { describe, expect, it } from 'vitest';
import { AI_CHOK_GUEST_GATE, aiChokGuestGate } from '@/lib/aiChokGuestGate';

describe('market observation board for guests', () => {
  it('shows the login prompt without calling /api/ai-chok when there is no session', () => {
    expect(aiChokGuestGate(undefined)).toEqual({ error: '시장 관찰판은 로그인 후 이용할 수 있어요.', limitReached: true, loginForMore: true });
    expect(aiChokGuestGate(null)).toBe(AI_CHOK_GUEST_GATE);
    expect(aiChokGuestGate('')).toBe(AI_CHOK_GUEST_GATE);
  });
  it('lets a signed-in user request the board', () => {
    expect(aiChokGuestGate('token')).toBeNull();
  });
});

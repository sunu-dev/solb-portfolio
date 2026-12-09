/**
 * The market observation board (/api/ai-chok) is for signed-in users only; the server answers 401 to guests.
 * Guests get the same login prompt locally, so the page does not send a request that always fails
 * (it showed up as a console error on every guest visit, 2026-12-09 audit).
 */
export const AI_CHOK_GUEST_GATE = {
  error: '시장 관찰판은 로그인 후 이용할 수 있어요.',
  limitReached: true,
  loginForMore: true,
} as const;

/** null means the request may be sent; otherwise show this gate without calling the server. */
export function aiChokGuestGate(accessToken: string | null | undefined): typeof AI_CHOK_GUEST_GATE | null {
  return accessToken ? null : AI_CHOK_GUEST_GATE;
}

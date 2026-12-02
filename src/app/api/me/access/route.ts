import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/apiRoute';
import { getServiceClient } from '@/lib/supabaseServer';
import { checkInviteAdmission, INVITE_UNAVAILABLE_MESSAGE } from '@/lib/inviteAdmission';

/**
 * 로그인한 본인이 들어올 수 있는지(초대·서비스 모드·점검) 서버 판정만 알려준다.
 *
 * 화면 진입(`AccountEntryGate`)과 비용 API(`/api/ai-analysis`·OCR·시장 관찰판)가
 * 같은 `checkInviteAdmission` 결과를 쓰게 해서, 화면은 열렸는데 API는 거절하는 어긋남을 없앤다.
 * 클라이언트는 더 이상 본인 행의 `invited_by_code` 값을 직접 증거로 쓰지 않는다.
 * 응답은 사용자별이라 공유 캐시에 넣지 않는다.
 */
export const GET = defineRoute({
  name: '/api/me/access',
  auth: 'user',
  deferLog: true,
  handler: async ({ user }) => {
    const headers = { 'Cache-Control': 'private, no-store' };
    const outcome = await checkInviteAdmission(getServiceClient(), user!);
    if (outcome.status === 'unavailable') {
      return NextResponse.json({ error: INVITE_UNAVAILABLE_MESSAGE, code: 'invite_check_unavailable' },
        { status: 503, headers: { ...headers, 'Retry-After': '5' } });
    }
    // required는 대기자 모드(새 가입 중단)인지도 알려 초대 화면 문구를 맞춘다.
    return NextResponse.json({
      access: outcome.status,
      ...(outcome.status === 'required' ? { mode: outcome.mode } : {}),
    }, { headers });
  },
});

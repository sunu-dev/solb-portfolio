import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defineRoute } from '@/lib/apiRoute';
import { getServiceClient } from '@/lib/supabaseServer';
import { checkInviteAdmission, MAINTENANCE_MESSAGE } from '@/lib/inviteAdmission';

/**
 * 초대 코드가 없는 사람의 가입 대기 신청 — 본인 것만 (2026-12-03).
 *
 * 사용자 결정: 초대 코드는 유지하며 운영하다가 나중에 없앤다. 그동안 코드가 없는 사람은 대기 신청을 남기고,
 * 관리자가 '입장 허용'을 누르면 바로 시작할 수 있다(`/api/admin/waitlist`).
 * 계정 ID와 시각만 저장한다. 연락처는 받지 않는다 — 입장 알림은 그 계정이 켠 푸시 기기로만 간다.
 * 응답은 사용자별이라 공유 캐시에 넣지 않는다.
 */

const headers = { 'Cache-Control': 'private, no-store' };
const READ_FAILED = '대기 신청 상태를 확인하지 못했어요. 잠시 후 다시 시도해주세요.';

type WaitlistRow = { requested_at: string; admitted_at: string | null } | null;

interface WaitlistView {
  requested: boolean;
  requestedAt: string | null;
  admitted: boolean;
}

function view(row: WaitlistRow): WaitlistView {
  return { requested: !!row, requestedAt: row?.requested_at ?? null, admitted: !!row?.admitted_at };
}

function failure(message: string, status = 503) {
  return NextResponse.json({ error: message }, { status, headers });
}

async function readOwn(db: SupabaseClient, userId: string): Promise<{ ok: true; row: WaitlistRow } | { ok: false }> {
  const { data, error } = await db.from('signup_waitlist')
    .select('requested_at, admitted_at').eq('user_id', userId).maybeSingle();
  return error ? { ok: false } : { ok: true, row: data as WaitlistRow };
}

export const GET = defineRoute({
  name: '/api/me/waitlist',
  auth: 'user',
  handler: async ({ userId }) => {
    const db = getServiceClient();
    if (!db) return failure(READ_FAILED);
    const own = await readOwn(db, userId!);
    if (!own.ok) return failure(READ_FAILED);
    return NextResponse.json(view(own.row), { headers });
  },
});

export const POST = defineRoute({
  name: '/api/me/waitlist',
  auth: 'user',
  handler: async ({ user, userId }) => {
    const db = getServiceClient();
    if (!db) return failure('대기 신청을 저장하지 못했어요. 잠시 후 다시 시도해주세요.');
    // 이미 들어올 수 있는 계정은 대기 명단에 올리지 않는다. 판정은 화면 진입·비용 API와 같은 서버 함수다.
    const admission = await checkInviteAdmission(db, user!);
    if (admission.status === 'allowed') {
      return NextResponse.json({ error: '이미 주비를 이용할 수 있는 계정이에요.', code: 'already_allowed' }, { status: 409, headers });
    }
    if (admission.status === 'maintenance') {
      return NextResponse.json({ error: MAINTENANCE_MESSAGE, code: 'service_maintenance' }, { status: 503, headers });
    }
    if (admission.status === 'unavailable') return failure('가입 조건을 확인하지 못했어요. 잠시 후 다시 시도해주세요.');

    // 이미 신청했다면 처음 신청한 시각을 그대로 둔다(순서가 바뀌지 않게).
    const inserted = await db.from('signup_waitlist')
      .upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
    if (inserted.error) return failure('대기 신청을 저장하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
    // 저장했다고 말하기 전에 실제로 남았는지 다시 읽는다(거짓 '신청 완료' 금지).
    const own = await readOwn(db, userId!);
    if (!own.ok || !own.row) return failure('대기 신청을 저장하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
    return NextResponse.json(view(own.row), { headers });
  },
});

export const DELETE = defineRoute({
  name: '/api/me/waitlist',
  auth: 'user',
  handler: async ({ userId }) => {
    const db = getServiceClient();
    if (!db) return failure('대기 신청을 취소하지 못했어요. 잠시 후 다시 시도해주세요.');
    // 이미 입장이 허용된 기록은 지우지 않는다(정원·초대 기록과 함께 남는다).
    const { error } = await db.from('signup_waitlist').delete().eq('user_id', userId!).is('admitted_at', null);
    if (error) return failure('대기 신청을 취소하지 못했어요. 잠시 후 다시 시도해주세요.');
    const own = await readOwn(db, userId!);
    if (!own.ok) return failure(READ_FAILED);
    return NextResponse.json(view(own.row), { headers });
  },
});

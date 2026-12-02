import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

/**
 * 계정 탈퇴.
 *
 * 2026-11-27 점검 P0: 표를 하나씩 지운 뒤 Auth 계정을 지워서, 중간에 하나만 실패해도 포트폴리오·동의·초대 기록은
 * 지워지고 로그인 계정은 남았다. 다시 로그인하면 초대 화면에 막혀 탈퇴를 다시 시도할 수 없었다.
 *
 * 이제 DB 함수 `delete_account`(migration 20261202000200) 하나가 사용자 행 삭제와 auth.users 삭제를
 * 같은 트랜잭션에서 한다. 실패하면 아무것도 바뀌지 않으므로 사용자는 그대로 다시 시도할 수 있다.
 */
const NOTHING_CHANGED = '계정을 삭제하지 못했어요. 아무것도 지우지 않았으니 잠시 후 다시 시도해주세요.';
// 요청이 DB에 닿았는지 모르는 경우(연결 끊김 등). 이미 지워졌을 수도 있어 '아무것도 안 지웠다'고 말하지 않는다.
const OUTCOME_UNKNOWN = '계정 삭제 결과를 확인하지 못했어요. 잠시 후 다시 시도해주세요.';

export async function POST(req: NextRequest) {
  // 서버 설정 상태와 무관하게 인증 없는 요청은 먼저 401로 닫는다.
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: '인증이 필요해요.' }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SERVICE_KEY
    || '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return NextResponse.json({ error: '서버 설정 오류' }, { status: 500 });
  }

  const token = authHeader.replace('Bearer ', '');

  // anon key로 토큰 검증
  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: { user }, error: authError } = await anonClient.auth.getUser(token);
  if (authError || !user) {
    return NextResponse.json({ error: '유효하지 않은 인증 정보입니다.' }, { status: 401 });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data, error } = await adminClient.rpc('delete_account', { p_user_id: user.id });
    if (error) {
      // DB가 오류 코드로 답했다면(함수 없음 PGRST202, SQL 오류 등) 트랜잭션이 되돌아가 아무것도 지워지지 않았다.
      // 코드가 없으면 연결 단계에서 끊긴 것이라 결과를 모른다.
      // 표를 하나씩 지우는 예전 방식으로 돌아가지 않는다 — 그게 부분 삭제의 원인이었다.
      const answered = typeof error.code === 'string' && error.code.length > 0;
      console.error('[account/delete] atomic delete failed', { code: error.code || 'no_response' });
      return NextResponse.json({
        error: answered ? NOTHING_CHANGED : OUTCOME_UNKNOWN,
        code: answered ? 'account_delete_failed' : 'account_delete_unknown',
      }, { status: 503 });
    }
    if (data !== true) {
      // 토큰은 유효했는데 auth.users 행이 없었다. 같은 요청이 먼저 끝났거나 이미 지워진 계정이다.
      console.warn('[account/delete] auth user already gone');
    }
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error('[account/delete]', e instanceof Error ? e.message : 'unknown');
    return NextResponse.json({ error: OUTCOME_UNKNOWN, code: 'account_delete_unknown' }, { status: 503 });
  }
}

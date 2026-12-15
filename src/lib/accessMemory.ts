import { AGE_GATE_VERSION, PRIVACY_VERSION, TERMS_VERSION } from '@/config/legalVersions';

/**
 * 이 브라우저에서 이미 입장 확인(초대·이용 동의)을 통과한 계정이면, 다시 올 때 확인 응답을 기다리지 않고 홈부터 보여 준다.
 * 확인은 뒤에서 그대로 하고, 통과하지 못하면 그때 해당 화면으로 바꾼다(2026-12-15 사용자 결정, 재방문 첫 화면 0.1초 목표).
 *
 * 2026-12-15 13:19 운영 로그인 재방문에서 동의 확인 7.2초·초대 확인 2.7초를 기다린 뒤에야 홈이 보였다(Supabase 무료 서버 지연).
 * 이 표시는 보안 경계가 아니다: 개인 데이터는 DB 권한 규칙이, 유료·AI 기능은 서버가 초대·성인 동의를 매번 다시 확인한다.
 * 약관·개인정보처리방침·연령 확인 버전이 바뀌면 기억은 무효가 되어 예전처럼 확인을 기다린다. 30일이 지나도 마찬가지다.
 */
export const ACCESS_MEMORY_KEY = 'joobi_access_ok_v1';
export const ACCESS_MEMORY_MAX_AGE_MS = 30 * 24 * 60 * 60_000;
type Part = 'consent' | 'invite';
type Memory = { userId: string; versions: string; at: number; consent?: true; invite?: true };

const versions = () => `${AGE_GATE_VERSION}|${TERMS_VERSION}|${PRIVACY_VERSION}`;
const browserStorage = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null => {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
};

function read(storage: Pick<Storage, 'getItem'>): Memory | null {
  try {
    const value = JSON.parse(storage.getItem(ACCESS_MEMORY_KEY) ?? 'null') as Partial<Memory> | null;
    if (!value || typeof value.userId !== 'string' || typeof value.versions !== 'string' || typeof value.at !== 'number') return null;
    return value as Memory;
  } catch {
    return null;
  }
}

export function hasRememberedAccess(userId: string, storage = browserStorage(), now = Date.now()): boolean {
  if (!storage) return false;
  const memory = read(storage);
  return !!memory && memory.userId === userId && memory.versions === versions()
    && memory.consent === true && memory.invite === true
    && now - memory.at >= 0 && now - memory.at < ACCESS_MEMORY_MAX_AGE_MS;
}

/** 한쪽 확인이 통과할 때마다 기록한다. 다른 계정·옛 버전의 기록은 새로 시작한다. */
export function rememberAccessPart(userId: string, part: Part, storage = browserStorage(), now = Date.now()): void {
  if (!storage) return;
  try {
    const previous = read(storage);
    const base: Memory = previous && previous.userId === userId && previous.versions === versions()
      ? previous : { userId, versions: versions(), at: now };
    storage.setItem(ACCESS_MEMORY_KEY, JSON.stringify({ ...base, [part]: true, at: now }));
  } catch { /* 기억하지 못하면 다음에도 확인을 기다릴 뿐이다 */ }
}

export function forgetAccess(storage = browserStorage()): void {
  try { storage?.removeItem(ACCESS_MEMORY_KEY); } catch { /* 무시 */ }
}

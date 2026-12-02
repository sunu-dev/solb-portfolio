import type { SupabaseClient } from '@supabase/supabase-js';
import { withAbortDeadline } from '@/lib/withAbortDeadline';
import { isServiceMode } from '@/lib/inviteAdmission';

/**
 * 주비 질문(AI 분석) 하루 횟수 — 관리자 화면 '서비스 설정'의 값을 실제 판정에 쓴다.
 *
 * 2026-11-27 점검 P0: 관리자 화면에서 한도를 저장해도 요청 판정은 환경값(ANALYSIS_DAILY_FREE, 기본 10)만 읽었다.
 *
 * 규칙 (등급 Free/PRO와 무관 — 투자 AI 접근은 멤버십과 분리한다는 정책 유지)
 *  - 관리자: ai_admin_limit. 0 = 개인 한도 없음(전체 일일 상한 totalCap까지만).
 *  - 회원: 서비스 모드가 open이면 ai_daily_limit('일반 유저'), 그 밖(beta·waitlist·maintenance)이면 ai_beta_limit('베타 유저').
 *  - 값이 없거나 숫자가 아니거나 설정을 읽지 못하면 환경값 기본 한도(fallback)를 쓴다. 이때 한도를 늘리지 않는다.
 *  - 모든 값은 0..totalCap으로 자른다. 회원 0은 그날 주비 질문을 쉬게 하는 값이다.
 */

export const AI_LIMIT_KEYS = ['service_mode', 'ai_beta_limit', 'ai_daily_limit', 'ai_admin_limit'] as const;
const READ_DEADLINE_MS = 2000;
const CACHE_MS = 60_000;

type LimitConfig = Partial<Record<typeof AI_LIMIT_KEYS[number], unknown>>;
let cached: { at: number; config: LimitConfig } | null = null;

function parseLimit(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value >= 0 ? value : null;
  if (typeof value !== 'string' || !/^\d{1,5}$/.test(value.trim())) return null;
  return Number.parseInt(value.trim(), 10);
}

/** 순수 판정. 테스트와 화면 설명이 같은 규칙을 쓴다. */
export function analysisDailyLimitFrom(
  config: LimitConfig | null,
  { isAdmin, fallback, totalCap }: { isAdmin: boolean; fallback: number; totalCap: number },
): number {
  const clamp = (value: number) => Math.max(0, Math.min(value, totalCap));
  if (!config) return clamp(fallback);
  if (isAdmin) {
    const admin = parseLimit(config.ai_admin_limit);
    if (admin === null) return clamp(fallback);
    return admin === 0 ? totalCap : clamp(admin);
  }
  const mode = isServiceMode(config.service_mode) ? config.service_mode : null;
  const member = parseLimit(mode === 'open' ? config.ai_daily_limit : config.ai_beta_limit);
  return clamp(member ?? fallback);
}

async function readLimitConfig(client: SupabaseClient | null, now: number): Promise<LimitConfig | null> {
  if (cached && now - cached.at < CACHE_MS) return cached.config;
  if (!client) return null;
  try {
    const { data, error } = await withAbortDeadline(signal => client
      .from('app_config')
      .select('key, value')
      .in('key', [...AI_LIMIT_KEYS])
      .abortSignal(signal), READ_DEADLINE_MS);
    if (error || !Array.isArray(data)) return null;
    const config: LimitConfig = {};
    for (const row of data as { key?: unknown; value?: unknown }[]) {
      if (typeof row?.key === 'string' && (AI_LIMIT_KEYS as readonly string[]).includes(row.key)) {
        config[row.key as typeof AI_LIMIT_KEYS[number]] = row.value;
      }
    }
    cached = { at: now, config };
    return config;
  } catch {
    return null;
  }
}

export async function resolveAnalysisDailyLimit(
  client: SupabaseClient | null,
  options: { isAdmin: boolean; fallback: number; totalCap: number; now?: number },
): Promise<number> {
  const config = await readLimitConfig(client, options.now ?? Date.now());
  if (!config) console.warn('[ai-daily-limit]', JSON.stringify({ outcome: 'fallback' }));
  return analysisDailyLimitFrom(config, options);
}

/** 테스트 전용: 모듈 캐시 비우기. */
export function resetAiDailyLimitCache() {
  cached = null;
}

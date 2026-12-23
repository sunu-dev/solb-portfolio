import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { buildScript, splitStatements, command } = createRequire(import.meta.url)('../../scripts/lib/joobi-db.cjs') as {
  buildScript(sql: string, readOnly: boolean): string; splitStatements(sql: string): string[];
  command(env?: Record<string, string | undefined>): [string, string[]];
};

describe('운영 DB 도구', () => {
  it.each(['commit; select 1', '/* 설명 */ BEGIN; select 1', '-- 설명\nrollback; select 1', 'select 1; end', 'select 1; abort',
    'start transaction; select 1', 'savepoint a; select 1', 'set transaction read write; select 1',
    'set local transaction_read_only = off; select 1', 'set session characteristics as transaction read write; select 1',
  ])('읽기 전용과 한 거래를 풀 수 있는 문장은 거절한다: %s', sql => {
    expect(() => buildScript(sql, true)).toThrow('거래 제어문');
    expect(() => buildScript(sql, false)).toThrow('거래 제어문');
  });

  it('파일 전체를 감싼 begin…commit 한 쌍은 벗기고, 그 안에 또 있으면 거절한다', () => {
    const script = buildScript('-- 설명\nbegin;\nselect 1;\nselect 2;\ncommit;\n', true);
    expect(script).not.toMatch(/\b(begin|commit)\b/i);
    expect(script.split('\n')[0]).toBe('set transaction read only;');
    expect(() => buildScript('begin; commit; begin; select 1; commit', true)).toThrow('거래 제어문');
  });

  it('글자 안의 commit이나 함수 본문의 begin은 막지 않는다', () => {
    const sql = "do $b1$ begin perform 1; end $b1$; select 'commit; x' as a";
    expect(splitStatements(sql)).toHaveLength(2);
    expect(buildScript(sql, true)).toContain("from (select 'commit; x' as a) t");
  });

  it('기본 조회는 첫 문장으로 읽기 전용을 건다', () => {
    expect(buildScript('select 1', true).split('\n')[0]).toBe('set transaction read only;');
    expect(buildScript('select 1', false)).not.toContain('read only');
  });

  it('대상을 정확히 적었을 때만 로컬로 가고, 잘못 적으면 운영으로 넘어가지 않고 멈춘다', () => {
    expect(command({ JOOBI_DB_TARGET: 'local' })[1]).toContain('joobi-local-db-1');
    expect(command({})[0]).toBe('ssh');
    expect(() => command({ JOOBI_DB_TARGET: 'Local' })).toThrow('local 또는 production');
  });
});

describe('브라우저 접속 허용 주소', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  const connectSrc = async (url: string) => {
    vi.resetModules(); vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', url);
    const rules = await (await import('../../next.config')).default.headers!();
    const policy = rules.flatMap(rule => rule.headers).find(header => header.key === 'Content-Security-Policy')!.value;
    return policy.split('; ').find(part => part.startsWith('connect-src'));
  };
  it('운영에서는 우리 서버와 DB 주소만 허용한다', async () => {
    expect(await connectSrc('https://db.joobi.kr')).toBe("connect-src 'self' https://db.joobi.kr");
  });
  it('로컬 시험 DB로 실행할 때만 그 주소를 더한다', async () => {
    expect(await connectSrc('http://127.0.0.1:55421')).toBe("connect-src 'self' https://db.joobi.kr http://127.0.0.1:55421");
    expect(await connectSrc("http://127.0.0.1:55421; script-src *")).toBe("connect-src 'self' https://db.joobi.kr");
  });
});

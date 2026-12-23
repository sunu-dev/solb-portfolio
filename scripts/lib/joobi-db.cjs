/**
 * 운영 DB(db.joobi.kr, 2026-12-18부터) 조회·변경 도구 — Supabase 관리 API(/database/query)를 대신한다.
 * SSH로 DB 서버에 들어가 컨테이너 안 psql로 실행하고, 마지막 문장의 결과 행을 JSON 배열로 돌려준다(관리 API와 같은 모양).
 *  - readOnly(기본 true): 한 트랜잭션 전체를 READ ONLY로 연다. 쓰기는 { readOnly: false }를 명시해야 한다.
 *  - 여러 문장은 한 트랜잭션으로 실행한다. 결과는 마지막 문장이 SELECT/WITH/VALUES이거나 RETURNING이 있을 때만 돌려준다.
 *  - begin·commit·set transaction 같은 거래 제어문은 거절한다. 중간에 끼면 읽기 전용과 '한 번에 되돌리기'가 풀린다(파일 전체를 감싼 한 쌍은 벗겨서 받는다).
 *  - JOOBI_DB_TARGET=local이면 운영 대신 로컬 시험 DB(scripts/local-db.sh)에 실행한다.
 *  - SSH 열쇠·주소는 JOOBI_DB_SSH_KEY·JOOBI_DB_HOST로 바꿀 수 있다. 비밀값은 출력하지 않는다.
 */
const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');

const HOST = process.env.JOOBI_DB_HOST || 'ubuntu@13.124.35.112';
const KEY = process.env.JOOBI_DB_SSH_KEY || path.join(os.homedir(), '.ssh', 'joobi-db-lightsail');
const PSQL = 'psql -U supabase_admin -d postgres -X -q -At -v ON_ERROR_STOP=1 --single-transaction';
const REMOTE = `cd /opt/joobi && sudo docker compose exec -T db ${PSQL}`;
function command(env = process.env) {
  if (env.JOOBI_DB_TARGET === 'local') return ['docker', ['exec', '-i', 'joobi-local-db-1', ...PSQL.split(' ')]];
  if (env.JOOBI_DB_TARGET && env.JOOBI_DB_TARGET !== 'production') throw new Error('JOOBI_DB_TARGET은 local 또는 production');
  return ['ssh', ['-i', KEY, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', HOST, REMOTE]];
}

/** 문자열·따옴표 식별자·$태그$ 본문·주석을 건너뛰며 최상위 세미콜론으로 나눈다. */
function splitStatements(sql) {
  const parts = []; let start = 0; let i = 0;
  while (i < sql.length) {
    const c = sql[i], n = sql[i + 1];
    if (c === '-' && n === '-') { const e = sql.indexOf('\n', i); i = e < 0 ? sql.length : e + 1; continue; }
    if (c === '/' && n === '*') { const e = sql.indexOf('*/', i + 2); i = e < 0 ? sql.length : e + 2; continue; }
    if (c === "'" || c === '"') { i++; while (i < sql.length && !(sql[i] === c && sql[i + 1] !== c)) i += sql[i] === c ? 2 : 1; i++; continue; }
    if (c === '$') {
      const m = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) { const e = sql.indexOf(m[0], i + m[0].length); i = e < 0 ? sql.length : e + m[0].length; continue; }
    }
    if (c === ';') { parts.push(sql.slice(start, i)); start = i + 1; }
    i++;
  }
  parts.push(sql.slice(start));
  return parts.map(s => s.trim()).filter(s => s.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').trim());
}

const stripLeadingComments = s => s.replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))*\s*/, '');
function returnsRows(stmt) {
  const head = stripLeadingComments(stmt).slice(0, 12).toLowerCase();
  if (/^(select|with|values|table)\b/.test(head)) return 'query';
  if (/^(insert|update|delete)\b/.test(head) && /\breturning\b/i.test(stmt)) return 'dml';
  return null;
}

const TRANSACTION_CONTROL = /^(begin|start\s+transaction|commit|end|rollback|abort|savepoint|release|prepare\s+transaction|set\s+(local\s+|session\s+)?(transaction|session\s+characteristics|(default_)?transaction_read_only))\b/i;
function buildScript(sql, readOnly) {
  const stmts = splitStatements(sql);
  if (!stmts.length) throw new Error('빈 SQL');
  // 파일 전체를 begin…commit 한 쌍으로 감싼 변경 파일은 벗겨서 받는다. 어차피 전체가 한 거래다.
  if (stmts.length > 2 && /^begin$/i.test(stripLeadingComments(stmts[0]).trim()) && /^commit$/i.test(stripLeadingComments(stmts.at(-1)).trim())) { stmts.shift(); stmts.pop(); }
  const control = stmts.map(stripLeadingComments).find(s => TRANSACTION_CONTROL.test(s));
  if (control) throw new Error(`거래 제어문은 쓸 수 없어요(전체를 한 거래로 실행해요): ${control.slice(0, 40)}`);
  const last = stmts.pop();
  const kind = returnsRows(last);
  const tail = kind === 'query' ? `select coalesce(jsonb_agg(t), '[]'::jsonb) from (${last}) t`
    : kind === 'dml' ? `with t as (${last}) select coalesce(jsonb_agg(t), '[]'::jsonb) from t`
    : `${last};\nselect '[]'::jsonb`;
  const marker = '__JOOBI_ROWS__';
  return [
    readOnly ? 'set transaction read only;' : '',
    ...stmts.map(s => s + ';'),
    `\\echo ${marker}`,
    tail.endsWith(';') ? tail : tail + ';',
  ].join('\n') + '\n';
}

function query(sql, options = {}) {
  const readOnly = typeof options === 'boolean' ? options : options.readOnly !== false;
  const script = buildScript(sql, readOnly);
  const [bin, args] = command();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('DB 질의 시간 초과(120초)')); }, options.timeoutMs ?? 120_000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`DB 질의 실패(${code}): ${err.trim().split('\n').slice(-3).join(' | ').slice(0, 600)}`));
      const at = out.lastIndexOf('__JOOBI_ROWS__');
      const json = (at < 0 ? '' : out.slice(at + '__JOOBI_ROWS__'.length)).trim().split('\n').filter(Boolean).pop() || '[]';
      try { resolve(JSON.parse(json)); } catch { reject(new Error('DB 결과를 읽지 못했어요')); }
    });
    child.stdin.end(script);
  });
}

module.exports = { query, splitStatements, buildScript, command };

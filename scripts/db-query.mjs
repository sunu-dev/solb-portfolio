#!/usr/bin/env node
// 운영 DB 조회(기본: 읽기 전용) — `npx supabase db query --remote`를 대신한다(2026-12-18 db.joobi.kr 이전).
//   node scripts/db-query.mjs --file query.sql          읽기 전용, 결과를 JSON 배열로 출력
//   node scripts/db-query.mjs "select count(*) from auth.users"
//   node scripts/db-query.mjs --write --file migration.sql   쓰기(운영 DB 변경 — 사용자 승인 후에만)
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { query } = createRequire(import.meta.url)('./lib/joobi-db.cjs');

const args = process.argv.slice(2);
const write = args.includes('--write');
const fileAt = args.indexOf('--file');
const sql = fileAt >= 0 ? readFileSync(args[fileAt + 1], 'utf8') : args.filter(a => !a.startsWith('--')).join(' ');
if (!sql.trim()) { console.error('사용: node scripts/db-query.mjs [--write] (--file 파일 | "SQL")'); process.exit(2); }
try {
  const rows = await query(sql, { readOnly: !write });
  console.log(JSON.stringify(rows, null, 2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

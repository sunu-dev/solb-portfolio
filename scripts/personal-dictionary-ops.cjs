/** Additive migration only; no customer rows, question text or secrets in output. */
const joobiDb = require('./lib/joobi-db.cjs'); // 운영 DB(db.joobi.kr) — 2026-12-18 Supabase 관리 API 대체
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const action = process.argv[2] || 'verify';
if (!['apply', 'verify'].includes(action)) throw new Error('Unsupported operation');
async function query(sql, readOnly = true) { return joobiDb.query(sql, { readOnly }); }
(async () => {
  const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261104000100_personal_dictionary.sql'), 'utf8');
  if (action === 'apply') await query(migration, false);
  const result = await query(`SELECT c.relrowsecurity AS rls, (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='personal_dictionary') AS policies, has_table_privilege('anon','public.personal_dictionary','SELECT') AS anon_read, has_table_privilege('authenticated','public.personal_dictionary','SELECT,INSERT,UPDATE,DELETE') AS authenticated_access FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid WHERE n.nspname='public' AND c.relname='personal_dictionary';`, true);
  if (!result[0]?.rls || result[0].anon_read || !result[0].authenticated_access || Number(result[0].policies) !== 1) throw new Error('Dictionary protection verification failed');
  const summary = { operation: action, migrationSha256: crypto.createHash('sha256').update(migration).digest('hex'), protection: result[0] };
  fs.mkdirSync(path.join(root, 'artifacts/personal-learning-20261104'), { recursive: true });
  fs.writeFileSync(path.join(root, 'artifacts/personal-learning-20261104/database-verification.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
})().catch(error => { console.error(error.message); process.exitCode = 1; });

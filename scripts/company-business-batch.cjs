/**
 * CLI batch for company explanations (2026-12-09 AI-review policy). Logic lives in src/lib/companyBusiness/batch.ts.
 * Never prints environment values. Production writes happen only in `publish`, and only with COMPANY_BUSINESS_PUBLISH_CONFIRM=yes.
 *
 *   node scripts/company-business-batch.cjs collect priority-us|requeued-us|SYM1,SYM2 --dir <dir> [--retry]
 *   node scripts/company-business-batch.cjs packets --dir <dir>
 *   node scripts/company-business-batch.cjs validate --dir <dir>
 *   COMPANY_BUSINESS_PUBLISH_CONFIRM=yes node scripts/company-business-batch.cjs publish --dir <dir> [--limit N] [--retry]
 *   node scripts/company-business-batch.cjs status --dir <dir>
 */
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const { load } = require('./company-business-engine.cjs');
const root = path.resolve(__dirname, '..');
const lib = name => load(path.join(root, 'src/lib/companyBusiness', name + '.ts'));
const KR = "'^([A-Z0-9]{6}[.](KS|KQ)|[0-9][A-Z0-9]{5})$'";
const LISTS = {
  'priority-us': `select symbol,state from company_business_private.jobs where priority=0 and symbol !~ ${KR} order by symbol`,
  'requeued-us': `select symbol,state from company_business_private.jobs where state='queued' and reason in ('newer_annual_report','issuer_mapping_changed') and symbol !~ ${KR} order by symbol`,
};

function args(argv) {
  const out = { positional: [], retry: false, dir: process.env.COMPANY_BUSINESS_BATCH_DIR, limit: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') out.dir = argv[++i];
    else if (argv[i] === '--limit') out.limit = Number(argv[++i]);
    else if (argv[i] === '--retry') out.retry = true;
    else out.positional.push(argv[i]);
  }
  if (!out.dir) throw new Error('--dir <working directory> required');
  if (out.limit !== undefined && (!Number.isInteger(out.limit) || out.limit < 1)) throw new Error('--limit must be a positive integer');
  return out;
}
/** Read-only production query through the linked Supabase CLI; rows are untrusted data and validated by the batch. */
function jobList(name) {
  const stdout = execFileSync('npx', ['supabase', 'db', 'query', '--remote', '--read-only', '--output-format', 'json', LISTS[name]],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 20_000_000 });
  const rows = JSON.parse(stdout.slice(stdout.indexOf('{'))).rows;
  if (!Array.isArray(rows)) throw new Error('job_list_unreadable');
  return rows.map(r => ({ symbol: String(r.symbol), state: String(r.state) }));
}
/** Only the Supabase service variables are read from .env.local, and only for publish. */
function loadSupabaseEnv() {
  const wanted = new Set(['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SERVICE_KEY']);
  for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_]+)=(.*)$/);
    if (match && wanted.has(match[1]) && !process.env[match[1]]) process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '');
  }
}

async function main() {
  const mode = process.argv[2], opts = args(process.argv.slice(3)), batch = lib('batch');
  let directory;
  const deps = { dir: path.resolve(opts.dir), env: process.env, now: () => new Date().toISOString(), log: line => console.log(line),
    jobList: async name => jobList(name),
    collect: async symbol => { const sources = lib('sources'); directory ??= await sources.secDirectory(); return sources.collectSecBusiness(symbol, directory); },
    latestAnnual: (symbol, issuerId) => lib('sources').checkSecAnnualFiling(symbol, issuerId),
    publish: (symbol, snapshot, record) => lib('store').publishBusinessWithAiReview(symbol, snapshot, record) };
  if (mode === 'collect') { if (!opts.positional[0]) throw new Error('collect target required: priority-us | requeued-us | SYM1,SYM2'); await batch.collectBatch(opts.positional[0], deps, { retry: opts.retry }); }
  else if (mode === 'packets') batch.writePackets(deps);
  else if (mode === 'validate') batch.validateBatch(deps);
  else if (mode === 'publish') {
    if (deps.env[batch.PUBLISH_CONFIRM_ENV] !== 'yes') throw new Error(`publish_confirmation_required: set ${batch.PUBLISH_CONFIRM_ENV}=yes`);
    loadSupabaseEnv(); await batch.publishBatch(deps, { retry: opts.retry, limit: opts.limit });
  }
  else if (mode === 'status') batch.batchStatus(deps);
  else throw new Error('mode required: collect | packets | validate | publish | status');
}
main().catch(error => { const text = error instanceof Error ? error.message : 'operation_failed'; console.error(/https?:|key=|token=|eyJ/i.test(text) ? 'operation_failed' : text); process.exitCode = 1; });

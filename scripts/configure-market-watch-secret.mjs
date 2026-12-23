/** Provision the existing production cron bearer in the DB Vault without logging it.
 * Run with CRON_SECRET loaded from its production env file. The value travels only through SSH standard input.
 * This does not enable jobs; deploy routes before applying the schedule SQL.
 */
import { createRequire } from 'node:module';
const { query } = createRequire(import.meta.url)('./lib/joobi-db.cjs'); // 운영 DB(db.joobi.kr)

const secret = process.env.CRON_SECRET;
if (!secret) throw new Error('A configured production CRON_SECRET is required');
const value = "'" + secret.replaceAll("'", "''") + "'";
try {
  await query(`do $configure$
declare secret_id uuid;
begin
  select id into secret_id from vault.secrets where name = 'joobi_market_watch_cron_secret';
  if secret_id is null then
    perform vault.create_secret(${value}, 'joobi_market_watch_cron_secret');
  else
    perform vault.update_secret(secret_id, ${value});
  end if;
end;
$configure$`, { readOnly: false });
} catch {
  // The failure output may contain SQL context. Never print that context.
  throw new Error('Could not configure the market watch Vault secret');
}
console.log('Market watch Vault secret configured');

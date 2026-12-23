#!/usr/bin/env bash
# 로컬 시험용 DB(운영과 같은 구성, 회원 데이터 없음). 파일은 artifacts/local-db/ 에만 둔다(커밋하지 않음).
#   bash scripts/local-db.sh refresh   운영 DB에서 구조와 '회원 정보가 없는 표'만 내려받는다(읽기만, SSH 필요)
#   bash scripts/local-db.sh up        켜기. 처음이면 구조·데이터를 넣는다
#   bash scripts/local-db.sh env       .env.local의 DB 주소·열쇠 4개와 로컬 투자 기록 열쇠를 로컬 값으로 바꾼다(다른 값은 그대로)
#   bash scripts/local-db.sh user      시험 계정(tester@joobi.test)을 만들고 로그인 정보를 artifacts/local-db/session.json에 저장
#   bash scripts/local-db.sh psql      SQL을 표준입력으로 실행
#   bash scripts/local-db.sh down | reset   끄기 | 데이터까지 지우고 처음부터
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=artifacts/local-db; ENV="$DIR/.env"; URL=http://127.0.0.1:55421
mkdir -p "$DIR"; chmod 700 "$DIR"
# 회원·방문자와 연결되는 표는 넣지 않는다. 늘릴 때는 user_id·ip·email·내용 칸이 없는 표인지 먼저 확인한다.
TABLES=(public.stock_listings public.market_watch_events public.market_watch_runs public.stock_daily_briefs public.app_config
  company_business_private.control company_business_private.days company_business_private.jobs company_business_private.audit)
SCHEMAS=(public company_business_private market_cause_private)
dc() { docker compose --env-file "$ENV" -f infra/local-db/compose.yml "$@"; }
sql() { dc exec -T db psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
val() { grep "^$1=" "$ENV" | cut -d= -f2-; }

check_seed() { # 허용 목록 밖의 표가 섞이면 멈춘다
  local extra; extra=$(grep -oE '^COPY "?[a-z_]+"?\."?[a-z_]+"?' "$1" | sed -E 's/^COPY //; s/"//g' | sort -u | grep -vxF "$(printf '%s\n' "${TABLES[@]}")" || true)
  [ -z "$extra" ] || { echo "허용하지 않은 표가 있어 멈춥니다: $extra"; exit 1; }
}

case "${1:-}" in
refresh)
  HOST="${JOOBI_DB_HOST:-ubuntu@13.124.35.112}"; KEY="${JOOBI_DB_SSH_KEY:-$HOME/.ssh/joobi-db-lightsail}"
  remote() { ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=15 "$HOST" "cd /opt/joobi && sudo docker compose exec -T db pg_dump -U supabase_admin -d postgres $*"; }
  remote --schema-only "${SCHEMAS[@]/#/--schema=}" > "$DIR/schema.sql.new"
  remote --data-only "${TABLES[@]/#/--table=}" > "$DIR/seed.sql.new"
  check_seed "$DIR/seed.sql.new"
  mv "$DIR/schema.sql.new" "$DIR/schema.sql"; mv "$DIR/seed.sql.new" "$DIR/seed.sql"; rm -f "$DIR/after.sql"
  echo "내려받았어요. 새로 넣으려면: bash scripts/local-db.sh reset && bash scripts/local-db.sh up" ;;
up)
  [ -f "$ENV" ] || python3 infra/db-server/stack/gen-secrets.py "$ENV"
  dc up -d --wait db; dc up -d
  # 로그인 표(auth.users)가 생겨야 구조를 넣을 수 있다
  for _ in $(seq 1 60); do curl -fs "$URL/auth/v1/health" >/dev/null && break; sleep 1; done
  if [ "$(sql -At -c "select to_regclass('public.user_portfolios') is null")" = t ]; then
    [ -f "$DIR/schema.sql" ] && [ -f "$DIR/seed.sql" ] || { echo "먼저 bash scripts/local-db.sh refresh"; exit 1; }
    check_seed "$DIR/seed.sql"
    # Supabase 기본 권한이 새 표·함수를 anon에게 열어 주는 것을 막고, 구조 파일에 적힌 권한만 남긴다(2026-12-19 사고와 같은 원인).
    { for s in "${SCHEMAS[@]}"; do echo "create schema if not exists $s;"; done
      for owner in postgres supabase_admin; do for kind in tables functions sequences; do
        echo "alter default privileges for role $owner in schema public revoke all on $kind from anon, authenticated, service_role;"; done; done
      echo "alter default privileges for role postgres revoke execute on functions from public;"
    } | sql
    sed -E 's/^CREATE SCHEMA (IF NOT EXISTS )?/CREATE SCHEMA IF NOT EXISTS /' "$DIR/schema.sql" | sql --single-transaction >/dev/null
    if [ -f "$DIR/after.sql" ]; then sql --single-transaction < "$DIR/after.sql" >/dev/null; fi
    { echo "set session_replication_role = replica;"; cat "$DIR/seed.sql"; } | sql --single-transaction >/dev/null
    sql -c "drop trigger if exists on_auth_user_created_profile on auth.users" -c "create trigger on_auth_user_created_profile after insert on auth.users for each row execute function public.handle_new_user_profile()" 2>/dev/null
    sql -c "notify pgrst, 'reload schema'"
    echo "구조와 데이터를 넣었어요."
  fi
  echo "켜졌어요: $URL" ;;
env)
  [ -f .env.local ] || { echo ".env.local이 없어요"; exit 1; }
  ANON=$(val ANON_KEY) SERVICE=$(val SERVICE_ROLE_KEY) URL=$URL python3 - <<'PY'
import os, re, base64, secrets
new = {'NEXT_PUBLIC_SUPABASE_URL': os.environ['URL'], 'NEXT_PUBLIC_SUPABASE_ANON_KEY': os.environ['ANON'],
       'SUPABASE_SERVICE_ROLE_KEY': os.environ['SERVICE'], 'SUPABASE_SERVICE_KEY': os.environ['SERVICE']}
lines = open('.env.local').read().split('\n')
if not any(l.startswith('PORTFOLIO_DATA_KEY_CURRENT=') for l in lines): new['PORTFOLIO_DATA_KEY_CURRENT'] = base64.b64encode(secrets.token_bytes(32)).decode()
seen = set(); out = []
for l in lines:
    m = re.match(r'^([A-Z_]+)=', l)
    if m and m[1] in new:
        if m[1] in seen: continue
        seen.add(m[1]); out.append(f'{m[1]}={new[m[1]]}')
    else: out.append(l)
while out and not out[-1]: out.pop()
out += [f'{k}={v}' for k, v in new.items() if k not in seen]
fd = os.open('.env.local.tmp', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, 'w') as f: f.write('\n'.join(out) + '\n')
os.replace('.env.local.tmp', '.env.local')
print('바꾼 이름:', ', '.join(new))
PY
  ;;
user)
  [ -f "$DIR/tester-password" ] || (umask 077; openssl rand -hex 16 > "$DIR/tester-password")
  PASS=$(cat "$DIR/tester-password"); body="{\"email\":\"tester@joobi.test\",\"password\":\"$PASS\"}"
  curl -s -o /dev/null -X POST "$URL/auth/v1/signup" -H 'content-type: application/json' -d @- <<<"$body"
  (umask 077; curl -fs -X POST "$URL/auth/v1/token?grant_type=password" -H 'content-type: application/json' -d @- <<<"$body" > "$DIR/session.json")
  echo "시험 계정 로그인 정보: $DIR/session.json (브라우저 저장소 이름 sb-127-auth-token)" ;;
psql) shift; sql "$@" ;;
down) dc stop ;;
reset) dc down -v ;;
*) sed -n 2,10p "$0"; exit 2 ;;
esac

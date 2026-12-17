#!/usr/bin/env bash
# 운영(Production) Vercel 환경변수를 새 DB 서버(db.joobi.kr) 값으로 바꾸고, 예약 작업 비밀값을 새 DB Vault에 넣는다.
# 값은 화면·명령 기록·인자에 남기지 않는다(파이프·SSH 표준입력만 쓴다).
# 미리보기·개발 환경 값은 그대로 둔다 — 되돌릴 때 그 값을 쓴다.
# 사용(저장소 루트에서): bash infra/db-server/switch-vercel-env.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
HOST="${JOOBI_DB_HOST:-ubuntu@13.124.35.112}"
KEY="${JOOBI_DB_SSH_KEY:-$HOME/.ssh/joobi-db-lightsail}"
NEW_URL="https://db.joobi.kr"

tmp=$(mktemp); chmod 600 "$tmp"; trap 'rm -f "$tmp"' EXIT

echo "1/3 지금 운영 예약 작업 비밀값(CRON_SECRET)을 새 DB에 넣어요"
vercel env pull "$tmp" --environment=production --yes >/dev/null 2>&1
cron=$(grep '^CRON_SECRET=' "$tmp" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')
rm -f "$tmp"
[ -n "$cron" ] || { echo "CRON_SECRET를 읽지 못해 멈춥니다."; exit 1; }
printf '%s\n' "$cron" | ssh -i "$KEY" "$HOST" '
  set -euo pipefail
  IFS= read -r s
  cd /opt/joobi
  printf "do \$m\$ declare sid uuid; begin select id into sid from vault.secrets where name = %s; if sid is null then perform vault.create_secret(\$k\$%s\$k\$, %s); else perform vault.update_secret(sid, \$k\$%s\$k\$); end if; end \$m\$;\nselect length(decrypted_secret) > 0 from vault.decrypted_secrets where name = %s;\n" \
    "'"'"'joobi_market_watch_cron_secret'"'"'" "$s" "'"'"'joobi_market_watch_cron_secret'"'"'" "$s" "'"'"'joobi_market_watch_cron_secret'"'"'" \
    | sudo docker compose exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -Atq | grep -qx t || { echo "   새 DB 저장 실패"; exit 1; }
  echo "   새 DB에 저장했어요"
'

echo "2/3 새 서버 열쇠를 읽어요"
keys=$(ssh -i "$KEY" "$HOST" 'cd /opt/joobi && grep -E "^(ANON_KEY|SERVICE_ROLE_KEY)=" .env')
anon=$(printf '%s\n' "$keys" | grep '^ANON_KEY=' | cut -d= -f2-)
service=$(printf '%s\n' "$keys" | grep '^SERVICE_ROLE_KEY=' | cut -d= -f2-)
unset keys
[ -n "$anon" ] && [ -n "$service" ] || { echo "새 서버 열쇠를 읽지 못해 멈춥니다."; exit 1; }

echo "3/3 Vercel 운영 환경변수를 바꿔요"
set_prod() { # $1 이름, 값은 표준입력
  vercel env remove "$1" --environment production --confirm-name "$1" </dev/null >/dev/null 2>&1 || true
  vercel env add "$1" --environment production --no-sensitive --yes >/dev/null 2>&1
  echo "   $1 바꿈"
}
printf '%s' "$NEW_URL" | set_prod NEXT_PUBLIC_SUPABASE_URL
printf '%s' "$anon" | set_prod NEXT_PUBLIC_SUPABASE_ANON_KEY
printf '%s' "$service" | set_prod SUPABASE_SERVICE_KEY
unset anon service cron

echo "끝났어요. 이제 git push 하면 새 설정으로 배포돼요."

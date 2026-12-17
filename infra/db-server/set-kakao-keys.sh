#!/usr/bin/env bash
# 카카오 로그인 열쇠를 DB 서버(/opt/joobi/.env)에 넣는다. 열쇠는 화면·명령 기록·인자에 남지 않고 SSH 표준입력으로만 전달된다.
# 사용: bash infra/db-server/set-kakao-keys.sh
set -euo pipefail
HOST="${JOOBI_DB_HOST:-ubuntu@13.124.35.112}"
KEY="${JOOBI_DB_SSH_KEY:-$HOME/.ssh/joobi-db-lightsail}"

printf '카카오 REST API 키: '; stty -echo; IFS= read -r client_id; stty echo; echo
printf '카카오 Client Secret(카카오 로그인용): '; stty -echo; IFS= read -r client_secret; stty echo; echo
[ -n "$client_id" ] && [ -n "$client_secret" ] || { echo '빈 값이 있어 멈춥니다.'; exit 1; }

printf '%s\n%s\n' "$client_id" "$client_secret" | ssh -i "$KEY" "$HOST" '
  set -euo pipefail
  IFS= read -r id; IFS= read -r secret
  cd /opt/joobi
  tmp=$(mktemp); trap "rm -f $tmp" EXIT
  grep -v "^KAKAO_" .env > "$tmp" || true
  printf "KAKAO_ENABLED=true\nKAKAO_CLIENT_ID=%s\nKAKAO_SECRET=%s\n" "$id" "$secret" >> "$tmp"
  install -m 600 "$tmp" .env
  sudo docker compose up -d auth >/dev/null 2>&1
  echo "서버에 저장하고 로그인 서버를 다시 켰어요."
'

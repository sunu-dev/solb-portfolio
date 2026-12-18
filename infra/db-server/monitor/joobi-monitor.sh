#!/usr/bin/env bash
# 주비 DB 서버 안 감시(root, 5분마다). 문제가 생기거나 바뀔 때·풀릴 때만 Slack에 알리고, 계속되면 6시간마다 다시 알린다.
set -uo pipefail
cd /opt/joobi
STATE_DIR=/var/lib/joobi-monitor; mkdir -p "$STATE_DIR"
HOOK_FILE=/opt/joobi/monitor/slack.url
problems=()
psql_q() { timeout 10 docker compose exec -T db psql -U supabase_admin -d postgres -Atc "$1" 2>/dev/null; }

# 1) 부품 상태
for svc in db auth rest caddy; do
  st=$(docker compose ps --format '{{.Service}} {{.State}} {{.Health}}' 2>/dev/null | awk -v s="$svc" '$1==s {print $2, $3}')
  case "$st" in "running healthy"|"running ") ;; *) problems+=("$svc 부품 상태 이상: ${st:-없음}");; esac
done
# 2) DB 응답 속도
t0=$(date +%s%N); ok=$(psql_q "select 1"); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
[ "$ok" = 1 ] || problems+=("DB가 응답하지 않아요")
[ "$ok" = 1 ] && [ "$ms" -gt 1500 ] && problems+=("DB 응답이 느려요: ${ms}ms")
# 3) 바깥 주소(인증서·입구 포함)
code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' https://db.joobi.kr/auth/v1/health)
[ "$code" = 200 ] || problems+=("https://db.joobi.kr 로그인 서버 응답 $code")
days=$(echo | timeout 10 openssl s_client -connect db.joobi.kr:443 -servername db.joobi.kr 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [ -n "$days" ]; then left=$(( ($(date -d "$days" +%s) - $(date +%s)) / 86400 )); [ "$left" -lt 14 ] && problems+=("HTTPS 인증서 만료까지 ${left}일"); fi
# 4) 디스크·메모리
disk=$(df --output=pcent / | tail -1 | tr -dc 0-9); [ "$disk" -gt 80 ] && problems+=("디스크 ${disk}% 사용")
avail=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo); [ "$avail" -lt 200 ] && problems+=("남은 메모리 ${avail}MB")
swap=$(free -m | awk '/Swap/ {print $3}'); [ "$swap" -gt 300 ] && problems+=("스왑 ${swap}MB 사용(메모리 부족 신호)")
# 5) 백업
last=/var/backups/joobi/last-success
if [ -f "$last" ]; then age_h=$(( ($(date +%s) - $(stat -c %Y "$last")) / 3600 )); [ "$age_h" -gt 26 ] && problems+=("마지막 백업 성공이 ${age_h}시간 전"); else problems+=("백업 성공 기록이 없어요"); fi
systemctl is-failed --quiet joobi-backup.service && problems+=("마지막 백업 실행이 실패했어요(journalctl -u joobi-backup)")
# 6) 예약 작업(최근 30분)
failed=$(psql_q "select count(*) from cron.job_run_details where status='failed' and start_time > now() - interval '30 minutes'")
[ -n "$failed" ] && [ "$failed" -gt 0 ] && problems+=("예약 작업 실패 ${failed}건(최근 30분)")
bad=$(psql_q "select count(*) from net._http_response where created > now() - interval '30 minutes' and (status_code is null or status_code >= 400)")
[ -n "$bad" ] && [ "$bad" -gt 1 ] && problems+=("예약 작업이 부른 Vercel 응답 실패 ${bad}건(최근 30분)")

summary=$(printf '%s\n' "${problems[@]}" | sed '/^$/d')
prev=$(cat "$STATE_DIR/state" 2>/dev/null || true)
last_sent=$(cat "$STATE_DIR/sent_at" 2>/dev/null || echo 0)
now=$(date +%s)
send() {
  [ -s "$HOOK_FILE" ] || { echo "Slack 주소 없음: $1"; return; }
  payload=$(python3 -c 'import json,sys; print(json.dumps({"text": sys.argv[1]}))' "$1")
  printf 'url = "%s"\n' "$(cat "$HOOK_FILE")" | curl -s -m 10 -K - -X POST -H 'Content-Type: application/json' --data "$payload" >/dev/null && echo "$now" > "$STATE_DIR/sent_at"
}
if [ -n "$summary" ]; then
  if [ "$summary" != "$prev" ] || [ $((now - last_sent)) -gt 21600 ]; then
    send "🔴 주비 DB 서버(db.joobi.kr) 확인 필요 — $(TZ=Asia/Seoul date '+%m/%d %H:%M')
$(printf '%s\n' "$summary" | sed 's/^/• /')"
  fi
elif [ -n "$prev" ]; then
  send "🟢 주비 DB 서버(db.joobi.kr) 정상으로 돌아왔어요 — $(TZ=Asia/Seoul date '+%m/%d %H:%M') (DB ${ms}ms)"
fi
printf '%s' "$summary" > "$STATE_DIR/state"
echo "점검 $(date -u +%FT%TZ): 문제 ${#problems[@]}개, DB ${ms}ms, 디스크 ${disk}%, 메모리 ${avail}MB"

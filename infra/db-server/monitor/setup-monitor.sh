#!/usr/bin/env bash
# 감시 알림 연결(사용자가 맥에서 한 번 실행): Vercel 운영의 SLACK_WEBHOOK_URL을
#  ① DB 서버(/opt/joobi/monitor/slack.url)와 ② GitHub 저장소 비밀값(SLACK_WEBHOOK_URL)에 넣고, 시험 메시지를 보낸다.
# 값은 화면·인자에 남기지 않는다(파이프·SSH 표준입력만).
set -euo pipefail
cd "$(dirname "$0")/../../.."
HOST="${JOOBI_DB_HOST:-ubuntu@13.124.35.112}"
KEY="${JOOBI_DB_SSH_KEY:-$HOME/.ssh/joobi-db-lightsail}"
tmp=$(mktemp); chmod 600 "$tmp"; trap 'rm -f "$tmp"' EXIT
vercel env pull "$tmp" --environment=production --yes >/dev/null 2>&1
hook=$(grep '^SLACK_WEBHOOK_URL=' "$tmp" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')
rm -f "$tmp"
case "$hook" in https://hooks.slack.com/*) ;; *) echo "Vercel에서 Slack 주소를 읽지 못해 멈춥니다."; exit 1;; esac

printf '%s\n' "$hook" | ssh -i "$KEY" "$HOST" 'IFS= read -r h; sudo install -d -m 700 /opt/joobi/monitor; printf "%s" "$h" | sudo tee /opt/joobi/monitor/slack.url >/dev/null; sudo chmod 600 /opt/joobi/monitor/slack.url; sudo systemctl enable --now joobi-monitor.timer >/dev/null 2>&1; echo "1/3 서버 감시 켬(5분마다)"'
printf '%s' "$hook" | GH_TOKEN=$(gh auth token --user sunu-dev) gh secret set SLACK_WEBHOOK_URL --repo sunu-dev/solb-portfolio >/dev/null && echo "2/3 GitHub 바깥 감시에 Slack 주소 넣음"
payload='{"text":"✅ 주비 DB 서버 감시를 켰어요. 문제가 생기거나 풀릴 때만 여기에 알려요(서버 안 5분마다 · 바깥 10분마다)."}'
printf 'url = "%s"\n' "$hook" | curl -s -m 10 -K - -X POST -H 'Content-Type: application/json' --data "$payload" >/dev/null && echo "3/3 Slack에 시험 메시지를 보냈어요"
unset hook

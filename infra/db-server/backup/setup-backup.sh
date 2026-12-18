#!/usr/bin/env bash
# 백업 연결(사용자가 맥에서 한 번 실행):
#  1) 백업을 푸는 열쇠(age)를 이 맥에 만든다 — 이 파일은 비밀번호 관리자에 따로 보관하고 구글 드라이브에는 두지 않는다.
#  2) 브라우저로 구글 로그인해 서버가 "자기가 올린 파일만" 다룰 수 있게 연결한다(drive.file 권한).
#  3) 서버에 공개 열쇠와 연결 정보를 넣고 첫 백업을 돌린다.
# 값은 화면에 남기지 않고 SSH 표준입력으로만 보낸다.
set -euo pipefail
HOST="${JOOBI_DB_HOST:-ubuntu@13.124.35.112}"
KEY="${JOOBI_DB_SSH_KEY:-$HOME/.ssh/joobi-db-lightsail}"
DIR="$HOME/.config/joobi-backup"; AGE_KEY="$DIR/age-key.txt"
mkdir -p "$DIR"; chmod 700 "$DIR"

if [ ! -f "$AGE_KEY" ]; then age-keygen -o "$AGE_KEY" 2>/dev/null; chmod 600 "$AGE_KEY"; echo "1/3 백업 푸는 열쇠를 만들었어요: $AGE_KEY"; else echo "1/3 기존 열쇠를 써요: $AGE_KEY"; fi
pub=$(age-keygen -y "$AGE_KEY")

echo "2/3 맥의 기본 브라우저에 구글 로그인 창이 열려요. 백업을 둘 구글 계정으로 로그인하고 허용을 눌러 주세요."
echo "    창이 안 열리면 아래에 나오는 http://127.0.0.1:53682/auth?state=... 주소를 브라우저에 붙여 넣어 주세요."
# 안내(접속 주소)는 화면(stderr)으로, 연결 정보(stdout)만 변수로 받는다.
out=$(rclone authorize "drive" "eyJzY29wZSI6ImRyaXZlLmZpbGUifQ")
raw=$(printf '%s\n' "$out" | sed -n '/--->/,/<---End paste/p' | sed '1d;$d' | tr -d '\n')
unset out
# rclone 판에 따라 토큰 JSON 그대로, 또는 {"token": "..."}를 base64로 감싼 값이 나온다. 둘 다 토큰 JSON으로 맞춘다.
token=$(printf '%s' "$raw" | python3 -c '
import sys, base64, json
s = sys.stdin.read().strip()
if not s.startswith("{"):
    s = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)).decode()
d = json.loads(s)
if "token" in d and "access_token" not in d:
    d = json.loads(d["token"]) if isinstance(d["token"], str) else d["token"]
if not d.get("refresh_token"):
    sys.exit(1)
print(json.dumps(d, separators=(",", ":")))
') || { echo "구글 연결 정보를 읽지 못해 멈춥니다."; exit 1; }
unset raw

echo "3/3 서버에 넣고 첫 백업을 돌려요 (1분쯤)"
printf '%s\n%s\n' "$pub" "$token" | ssh -i "$KEY" "$HOST" '
  set -euo pipefail
  IFS= read -r pub; IFS= read -r token
  sudo install -d -m 700 /opt/joobi/backup
  printf "%s\n" "$pub" | sudo tee /opt/joobi/backup/recipients.txt >/dev/null
  printf "[gdrive]\ntype = drive\nscope = drive.file\ntoken = %s\n" "$token" | sudo tee /opt/joobi/backup/rclone.conf >/dev/null
  sudo chmod 600 /opt/joobi/backup/rclone.conf
  sudo systemctl start joobi-backup.service && sudo journalctl -u joobi-backup.service -n 3 --no-pager -o cat | grep "백업" || { echo "첫 백업 실패"; exit 1; }
'
unset token
echo "끝났어요. 꼭 해 주세요: $AGE_KEY 파일 내용을 비밀번호 관리자에 보관하세요. 이 열쇠가 없으면 백업을 풀 수 없어요."

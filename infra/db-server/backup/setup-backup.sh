#!/usr/bin/env bash
# 백업 연결(사용자가 맥에서 한 번 실행):
#  1) 백업을 푸는 열쇠(age)를 이 맥에 만든다(이미 있으면 그대로) — 비밀번호 관리자에 따로 보관한다.
#  2) AWS CloudShell에서 만든 "올리기만 되는" S3 열쇠 두 개를 화면에 보이지 않게 입력받는다.
#  3) 서버에 공개 열쇠와 S3 열쇠를 넣고 첫 백업을 돌린다. 값은 SSH 표준입력으로만 보낸다.
set -euo pipefail
HOST="${JOOBI_DB_HOST:-ubuntu@13.124.35.112}"
KEY="${JOOBI_DB_SSH_KEY:-$HOME/.ssh/joobi-db-lightsail}"
DIR="$HOME/.config/joobi-backup"; AGE_KEY="$DIR/age-key.txt"
mkdir -p "$DIR"; chmod 700 "$DIR"

if [ ! -f "$AGE_KEY" ]; then age-keygen -o "$AGE_KEY" 2>/dev/null; chmod 600 "$AGE_KEY"; echo "1/3 백업 푸는 열쇠를 만들었어요: $AGE_KEY"; else echo "1/3 기존 열쇠를 써요: $AGE_KEY"; fi
pub=$(age-keygen -y "$AGE_KEY")

echo "2/3 CloudShell에 나온 S3 열쇠 두 개를 붙여 넣어 주세요(글자는 안 보여요)."
printf '   AccessKeyId(AKIA로 시작): '; stty -echo; IFS= read -r kid; stty echo; echo
printf '   SecretAccessKey: '; stty -echo; IFS= read -r ksec; stty echo; echo
case "$kid" in AKIA*) ;; *) echo "AccessKeyId가 AKIA로 시작하지 않아 멈춥니다."; exit 1;; esac
[ ${#ksec} -ge 30 ] || { echo "SecretAccessKey가 너무 짧아 멈춥니다."; exit 1; }

echo "3/3 서버에 넣고 첫 백업을 돌려요 (1분쯤)"
printf '%s\n%s\n%s\n' "$pub" "$kid" "$ksec" | ssh -i "$KEY" "$HOST" '
  set -euo pipefail
  IFS= read -r pub; IFS= read -r kid; IFS= read -r ksec
  sudo install -d -m 700 /opt/joobi/backup
  printf "%s\n" "$pub" | sudo tee /opt/joobi/backup/recipients.txt >/dev/null
  printf "[s3]\ntype = s3\nprovider = AWS\naccess_key_id = %s\nsecret_access_key = %s\nregion = ap-northeast-2\nlocation_constraint = ap-northeast-2\nno_check_bucket = true\n" "$kid" "$ksec" | sudo tee /opt/joobi/backup/rclone.conf >/dev/null
  sudo chmod 600 /opt/joobi/backup/rclone.conf
  sudo systemctl start joobi-backup.service && sudo journalctl -u joobi-backup.service -n 5 --no-pager -o cat | grep "백업" || { echo "첫 백업 실패 — 알려 주세요"; exit 1; }
'
unset kid ksec
echo "끝났어요. 꼭 해 주세요: $AGE_KEY 파일 내용을 비밀번호 관리자에 보관하세요. 이 열쇠가 없으면 백업을 풀 수 없어요."

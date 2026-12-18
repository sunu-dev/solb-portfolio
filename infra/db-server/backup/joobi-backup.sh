#!/usr/bin/env bash
# 주비 DB 매일 백업(서버에서 root로, systemd 타이머가 실행): pg_dump → 내용 검사 → age 암호화 → S3 서울(joobi-personal-prod-backup-s3).
# 서버에는 공개 열쇠(recipients.txt)만 있다 — 서버가 털려도 지난 백업은 풀 수 없다. 푸는 열쇠는 사용자가 따로 보관.
# 보관 기간은 S3 수명 주기 규칙이 지운다(daily 8일 · weekly 29일 · monthly 190일) — 서버 열쇠는 올리기만 된다(읽기·목록·삭제 불가). 서버 안 2일.
set -euo pipefail
umask 077
B=/opt/joobi/backup
LOCAL=/var/backups/joobi
export RCLONE_CONFIG=$B/rclone.conf
REMOTE=s3:joobi-personal-prod-backup-s3
PUT=(rclone copyto --s3-no-check-bucket --s3-no-head --no-check-dest)
stamp=$(TZ=Asia/Seoul date +%Y%m%d-%H%M)
name="joobi-$stamp.dump.age"
mkdir -p "$LOCAL"
plain=$(mktemp "$LOCAL/.plain.XXXXXX"); trap 'shred -u "$plain" 2>/dev/null || rm -f "$plain"' EXIT

cd /opt/joobi
docker compose exec -T db pg_dump -U supabase_admin -d postgres -Fc > "$plain"
entries=$(docker compose exec -T db pg_restore -l < "$plain" | grep -c ' TABLE DATA ' || true)
size=$(stat -c %s "$plain")
if [ "$entries" -lt 50 ] || [ "$size" -lt 1000000 ]; then
  echo "백업 내용이 이상해요: 표 데이터 $entries개, ${size}바이트" >&2; exit 1
fi
age -R "$B/recipients.txt" -o "$LOCAL/$name" "$plain"

"${PUT[@]}" "$LOCAL/$name" "$REMOTE/daily/$name"
[ "$(TZ=Asia/Seoul date +%u)" = 7 ] && "${PUT[@]}" "$LOCAL/$name" "$REMOTE/weekly/$name"
[ "$(TZ=Asia/Seoul date +%d)" = 01 ] && "${PUT[@]}" "$LOCAL/$name" "$REMOTE/monthly/$name"
find "$LOCAL" -name 'joobi-*.dump.age' -mtime +2 -delete

printf '%s %s %s\n' "$(date -u +%FT%TZ)" "$name" "$(stat -c %s "$LOCAL/$name")" > "$LOCAL/last-success"
echo "백업 완료: $name (표 데이터 $entries개, 원본 ${size}바이트)"

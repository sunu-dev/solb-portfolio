#!/usr/bin/env bash
# 주비 DB 매일 백업(서버에서 root로, systemd 타이머가 실행): pg_dump → 내용 검사 → age 암호화 → 구글 드라이브.
# 서버에는 공개 열쇠(recipients.txt)만 있다 — 서버가 털려도 지난 백업은 풀 수 없다. 푸는 열쇠는 사용자가 따로 보관.
# 보관: daily 7일 · weekly(일요일) 4주 · monthly(1일) 6개월 · 서버 안 2일.
set -euo pipefail
umask 077
B=/opt/joobi/backup
LOCAL=/var/backups/joobi
export RCLONE_CONFIG=$B/rclone.conf
REMOTE=gdrive:joobi-db-backup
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

rclone copyto "$LOCAL/$name" "$REMOTE/daily/$name"
[ "$(TZ=Asia/Seoul date +%u)" = 7 ] && rclone copyto "$LOCAL/$name" "$REMOTE/weekly/$name"
[ "$(TZ=Asia/Seoul date +%d)" = 01 ] && rclone copyto "$LOCAL/$name" "$REMOTE/monthly/$name"
rclone delete --min-age 8d "$REMOTE/daily"
rclone delete --min-age 29d "$REMOTE/weekly"
rclone delete --min-age 190d "$REMOTE/monthly"
find "$LOCAL" -name 'joobi-*.dump.age' -mtime +2 -delete

printf '%s %s %s\n' "$(date -u +%FT%TZ)" "$name" "$(stat -c %s "$LOCAL/$name")" > "$LOCAL/last-success"
echo "백업 완료: $name (표 데이터 $entries개, 원본 ${size}바이트)"

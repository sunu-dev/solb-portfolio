#!/usr/bin/env bash
# 운영(Production) Vercel 환경변수를 옛 Supabase 값으로 되돌린다 — switch-vercel-env.sh의 반대.
# 옛 값은 미리보기(Preview) 환경에 그대로 남아 있으므로 거기서 읽어 운영에 넣는다.
# 값은 화면·명령 기록·인자에 남기지 않는다(파이프만 쓴다).
# 사용(저장소 루트에서): bash infra/db-server/restore-vercel-env.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

tmp=$(mktemp); chmod 600 "$tmp"; trap 'rm -f "$tmp"' EXIT
vercel env pull "$tmp" --environment=preview --yes >/dev/null 2>&1
value() { grep "^$1=" "$tmp" | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
url=$(value NEXT_PUBLIC_SUPABASE_URL); anon=$(value NEXT_PUBLIC_SUPABASE_ANON_KEY); service=$(value SUPABASE_SERVICE_KEY)
rm -f "$tmp"
case "$url" in https://*.supabase.co) ;; *) echo "미리보기 환경의 Supabase 주소가 예상과 달라 멈춥니다."; exit 1;; esac
[ -n "$anon" ] && [ -n "$service" ] || { echo "미리보기 환경에서 열쇠를 읽지 못해 멈춥니다."; exit 1; }

set_prod() { # $1 이름, 값은 표준입력
  vercel env remove "$1" --environment production --confirm-name "$1" </dev/null >/dev/null 2>&1 || true
  vercel env add "$1" --environment production --no-sensitive --yes >/dev/null 2>&1
  echo "   $1 되돌림"
}
printf '%s' "$url" | set_prod NEXT_PUBLIC_SUPABASE_URL
printf '%s' "$anon" | set_prod NEXT_PUBLIC_SUPABASE_ANON_KEY
printf '%s' "$service" | set_prod SUPABASE_SERVICE_KEY
unset url anon service
echo "끝났어요. 운영 환경변수가 옛 Supabase 값이에요. 이제 push해도 안전해요."

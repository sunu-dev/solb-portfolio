#!/usr/bin/env bash
# 투자 기록 암호화의 새 열쇠를 만들어, 비밀번호 관리자에 보관된 것을 확인한 다음에만 Vercel 운영 설정(PORTFOLIO_DATA_KEY_CURRENT)에 넣는다.
# - 열쇠는 화면·명령 기록·인자·파일에 남기지 않는다(클립보드로만 건네고 바로 비운다).
# - 기존 PORTFOLIO_DATA_KEY는 건드리지 않는다. 예전 기록과 백업을 여는 데 계속 필요하다.
# - 이미 새 열쇠 칸이 있으면 덮어쓰지 않고 멈춘다(그 열쇠로 잠긴 기록을 잃지 않게).
# 사용(저장소 루트에서): bash scripts/rotate-portfolio-key.sh
set -euo pipefail
cd "$(dirname "$0")/.."
NAME=PORTFOLIO_DATA_KEY_CURRENT
key=''; typed=''
trap 'printf "" | pbcopy; unset key typed' EXIT

list=$(vercel env ls production 2>&1) || { echo "Vercel 설정을 읽지 못해 멈춥니다."; exit 1; }
printf '%s\n' "$list" | grep -qw PORTFOLIO_DATA_KEY || { echo "기존 열쇠 PORTFOLIO_DATA_KEY가 보이지 않아 멈춥니다."; exit 1; }
if printf '%s\n' "$list" | grep -qw "$NAME"; then echo "$NAME 가 이미 있어 덮어쓰지 않고 멈춥니다."; exit 1; fi

key=$(openssl rand -base64 32)
printf '%s' "$key" | pbcopy
echo "1/3 새 열쇠를 클립보드에 복사했어요."
echo "    비밀번호 관리자에 새 항목(예: joobi 투자 기록 열쇠 2026-12)을 만들어 붙여넣고 저장하세요."
printf '    저장했으면 Enter: '; IFS= read -r _
printf '' | pbcopy

echo "2/3 제대로 보관됐는지 확인할게요. 비밀번호 관리자에서 그 값을 다시 복사해 여기에 붙여넣으세요(화면에는 안 보여요)."
ok=''
for _ in 1 2 3; do
  printf '    붙여넣고 Enter: '; IFS= read -rs typed; echo
  if [ "$typed" = "$key" ]; then ok=1; break; fi
  echo "    값이 달라요. 다시 복사해 주세요."
done
[ -n "$ok" ] || { echo "보관된 값을 확인하지 못해 아무것도 바꾸지 않고 멈춥니다."; exit 1; }

echo "3/3 Vercel 운영 설정에 넣어요."
printf '%s' "$key" | vercel env add "$NAME" --environment production --sensitive --yes >/dev/null 2>&1 \
  || { echo "Vercel에 넣지 못했어요. 바뀐 것은 없어요. 비밀번호 관리자의 새 항목은 지워도 됩니다."; exit 1; }
list=$(vercel env ls production 2>&1) || true
printf '%s\n' "$list" | grep -qw "$NAME" || { echo "넣은 값을 목록에서 찾지 못했어요. 확인이 필요해요."; exit 1; }
echo "끝났어요. 다음 배포부터 새 열쇠로 저장해요."

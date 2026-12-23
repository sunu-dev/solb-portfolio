# 운영 DB 서버 (db.joobi.kr)

2026-12-18부터 Supabase 대신 직접 운영한다. Lightsail 서울 1대에 Postgres·GoTrue(로그인)·PostgREST·Caddy를 Docker로 띄운다.
비밀값은 서버의 `/opt/joobi/.env`에만 있다. 이 저장소는 공개라 비밀값·회원 자료·운영 구조 덤프를 넣지 않는다.

| 하고 싶은 일 | 방법 |
|---|---|
| 운영 DB 조회(읽기 전용) | `node scripts/db-query.mjs "select …"` |
| 운영 DB 변경(승인 뒤에만) | `node scripts/db-query.mjs --write --file supabase/migrations/<파일>.sql` |
| 로컬 시험 DB | `bash scripts/local-db.sh up` → `env` → `user` (회원 자료 없음) |
| 로컬에서 변경 먼저 시험 | `bash scripts/local-db.sh psql --single-transaction < supabase/migrations/<파일>.sql` |
| 백업·복원 | `backup/` (매일 04:00 KST, S3에 암호화 보관) |
| 감시 | `monitor/` |
| 카카오 로그인 열쇠 | `set-kakao-keys.sh` |

도구가 파일 전체를 한 거래로 실행한다. 중간에 `commit` 같은 거래 제어문이 있으면 거절한다.

## 복원·이전 뒤 반드시 할 것

1. 표별 행 수 비교.
2. `grants-check.sql`: 권한 비교, 차이 0. 복원하면 기본 권한이 원래보다 넓게 붙을 수 있다.
3. `structure-check.sql`: 트리거·정책·함수·색인 비교, 차이 0. `public` 구조만 옮기면 `auth.users`에 붙은 가입 트리거가 빠진다.
4. 시험 계정으로 가입 → `public.profiles`에 행이 생기는지 확인.
5. 로그인 서버 설정(카카오 이메일 선택 동의 등)을 옛 서버와 하나씩 대조.

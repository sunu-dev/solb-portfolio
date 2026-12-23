# 기업 설명 엔진 v1

주식 초보자가 ‘무엇을 하는 회사인지, 누가 쓰는지, 어떻게 돈을 버는지’를 근거와 함께 이해하도록 하는 공통 처리 경로다. 종목 하나의 누락을 전체 카탈로그 결함으로 다룬다. 전체 8,020기업 후보를 유지하고 분류 충돌·국내 공급원 미설정을 분모에서 숨기지 않는다.

## 흐름
1. **전체 대기열:** 정적 검색 카탈로그의 기업 후보를 500건씩 최초 등록한다. 재실행은 이미 있는 행을 갱신하지 않는다. 대표 노출 기업832개(배치836곳)를 우선하지만 나머지도 대기열에 남는다.
2. **실체 확인:** SEC 공식 티커·CIK 목록과 해당 CIK의 submissions 티커를 교차 확인한다. 국내는 OpenDART 고유번호·종목코드와 기업개황을 교차 확인한다. 이름 유사도나 AI가 고른 주소로 회사와 출처를 연결하지 않는다.
3. **원문 수집:** 최신 10-K/20-F(정정 포함), 국내 사업보고서를 공식 목록에서 찾는다. 등록 도메인·고정 경로, 리다이렉트 차단, 크기·시간·ZIP 제한, 요청간1.1초 간격을 둔다. 정정 보고서에 사업 내용이 없으면 오래된 본문으로 조용히 대체하지 않는다.
4. **사업 구간 추출:** 표 안의 제목·문장부호·레이아웃용 셀까지 읽고 제목 구조로 사업 구간과 위험요인/재무 구간을 나눈다. 문서 최대32MB, 텍스트 블록12000개 제한을 유지한다. 보이는 본문만 후보로 삼는다. 키워드 점수는 근거 후보를 추리는 용도이며 사실 판정이 아니다. 구간을 확인하지 못하면 보류한다.
5. **한국어 설명 초안:** 하는 일·고객·수익 구조·점검 관점, 각35~220자. 각 항목에 원문의 정확한 구절과 문단ID를 연결한다. 금액·비율·주가 전망을 만들어 넣지 않는다. 데이터는 명령이 아니며 도구/임의URL/보유기록을 모델에 주지 않는다.
6. **검수:** 기업·자료·초안 지문을 묶고 별도 검수 요청이 네 항목의 뒷받침·충분성·초보자 이해도를 확인한다. 정확히 인용했다는 사실만으로 문장 의미가 입증되지는 않는다. 위험 가정을 현재 사업으로 표현하면 거절한다.
7. **편집 검수 또는 AI 검수 후 공개:** 모델이 자기 결과를 공개할 수 없다. 2026-12-09부터는 아래 ‘AI 검수 공개’ 경로도 허용한다. 원문·회사 일치·전체 주장·초보자 표현을 실제 확인한 별도 편집 검수 기록과 정확한 버전 지문이 필요하다. 수집·초안·검수 자동화와 무인 공개는 구분한다.
8. **저장·갱신:** 공개 조회는 준비된 설명만 읽는다. 그 연차보고서가 아직 발행사의 최신 연차보고서인지 14일 안에 확인된 동안만 공개하고, 보고서 접수 후 550일이 지나면 확인과 관계없이 보류한다(아래 ‘신선도’). 원문이 바뀌면 먼저 기존 승인을 무효화한다. 바뀌지 않은 문서에는 모델을 다시 호출하지 않는다.

## 운영 경계
- 단일 활성 작업·5분lease·fence 검증, 실행당1기업, 초기 운영 예약은 일1건, 수동 점검을 포함한 상한은 일2건. 기존 시장설명 공통 비용 원장을 공유한다. 불확실 호출 예약을 지우거나 일/월 한도를 올리지 않는다.
- 정상 초안은 검수 호출 전에 저장해 검수 장애 때 재작성 비용을 막는다. 실패는 하루 뒤 재시도,3회 누적 실패는30일 대기. 예산 보류는 다음UTC일자로 넘기며 실패 횟수로 소비하지 않는다.
- 무료 요금제에 맞춘 `00:20 UTC` 일1회 예약. 초기 작업허가 만료는2026-11-14 08:00UTC(17:00KST). 실제 품질·비용·처리량을 평가한 뒤 연장한다. 일1회 예약/일2건 상한은 검증 단계이며8,020개를 빠르게 채우는 처리량이 아니다.
- 자동 무인 공개는 현재 꺼져 있다. 속도를 높이려면 실제 검수 표본과 생성 비용, 재시도율, 자료 누락율을 측정하고 처리량/편집 검수 운영을 결정해야 한다.
- 원문 지문·검수·승인은 private schema에 저장한다. 익명/로그인사용자는 대기열 조회·수정·생성·승인을 실행하지 못한다. 공개 API에는 설명·출처·자료일·확인일·만료일만 전달한다. 공개 중지/철회 시 과거 정적 설명을 되살리지 않으며, 저장소 장애 때는 철회 여부를 확인할 수 없어 설명을 잠시 보류한다. 오류 로그에 공급자 응답·키·사용자 정보를 넣지 않는다.
- 기존5개 수동 상세 설명은 그대로 유지하며 이번 엔진에서 새로 검증한 회사 수로 계산하지 않는다. 본 엔진은 연차보고서의 사업 설명용이다. 실시간 사업 변경·M&A 공시 추적, 실적 예상/결과, 가격 등락 원인 엔진과 구분한다.

## 작업 명령
`node scripts/company-business-engine.cjs inventory|audit-sources|status|verify|apply|seed|worker-on|worker-off|publication-on|publication-off`

`audit-sources`는 전체 카탈로그의 공식 발행사 목록 연결 상태를 집계하며, 목록 일치를 사업 설명 완료로 계산하지 않는다. 영문자가 섞인 국내6자리 코드를 국내로 분류한다.

`collect SYMBOL`은 읽기전용 실제원천수집, `run SYMBOL`은 서버 환경에서 지정된 큐 작업1건을 처리한다. `inspect SYMBOL`은 편집 검수용 원문구절/초안/판정과지문을 파일로 저장한다. `review-packet SYMBOL`은 원문·초안·검수 상태를 읽기 전용 HTML로 나란히 보여준다. 초안이 없으면 없다고 표시하고 파일을 열거나 검사하는 행위로 승인하지 않는다. `approve SYMBOL review.json`은 해당 버전의 실제 편집 검수기록이 있어야 한다(사람 편집 승인 경로, 그대로 유지). `verify`/`apply`는 20261209 마이그레이션까지 포함해 10개 함수를 대조한다. 원천키·서비스키는 환경변수로만 설정하고 채팅/로그/보고서에 쓰지 않는다.

편집 검수 파일: `symbol`, `kind:"editorial"`, `evidenceHash`, `draftHash`, `identityChecked:true`, `claimsChecked:true`, `beginnerChecked:true`, 20자이상 `note`. 이 파일을 모델이 만들도록 요청하거나 통과용 문구로 자동 생성하지 않는다.

## 2026-12-09 AI 검수 공개 정책
- **결정(사용자, 2026-12-09):** 이번 배치부터 기업별 사람 편집 승인 대신, 엔진 자동 검사(validateDraft, 초안·원문 지문에 정확히 묶인 validateReview)와 **초안 작성자와 다른 Claude Code 에이전트의 엄격한 AI 검수**를 모두 통과하면 공개한다.
- 승인 기록은 `kind:'ai-review'`로 따로 남긴다(`symbol`, `evidenceHash`, `draftHash`, `drafter`, `reviewer`, `policyDate:'2026-12-09'`, `engineChecks:{draft:true,review:true}` + DB가 붙이는 `approvedAt`). 사람 편집 승인(`kind:'editorial'`)으로 기록하지 않으며, 감사 로그 action도 `ai_review_published`로 구분한다. 상태 집계는 `editoriallyApproved`와 `aiReviewApproved`를 나눠 센다.
- `public.publish_company_business_ai(symbol, snapshot, record)`(service_role 전용)는 기록 형식·작성자≠검수자·네 항목 검수 통과·인용문이 해당 문단에 그대로 있는지·출처 확인 시각(1일 이내)을 확인하고, **원문/초안 지문을 SQL에서 다시 계산해**(validation.ts `hash`와 같은 정렬 키 JSON + SHA-256) 기록·초안·검수의 지문과 하나라도 다르면 거절한다. 대기열에 없는 기업, 작업 중(lease) 기업, 저장된 것보다 오래된 연차보고서도 거절한다. 공개 조회 때마다 TypeScript가 지문과 초안·검수 규칙을 다시 검사하므로 DB를 통과한 값도 규칙에 어긋나면 보이지 않는다.
- `control.model_until`은 연장하지 않는다. 예전 Haiku 일일 작업자는 멈춘 채로 두고 CLI 배치가 초안을 만든다.
- 이미 사람 편집 승인으로 공개된 기업은 배치 대상(`priority-us`)에서 제외한다.

## 신선도와 매일 재확인
- 공개 조건: `evidence.sourceCheckedAt`(없으면 `retrievedAt`)이 14일 이내 **그리고** `publishedAt`+550일 이전. SQL `company_business_private.source_fresh()`와 validation.ts `evidenceReasons`/`businessValidUntil`이 같은 규칙이다. 화면의 만료일 `validUntil = min(마지막 확인+14일, 접수+550일)`.
- `sourceCheckedAt`은 원문 지문에 들어가지 않는다. 재확인으로 시각만 바뀌고 초안·검수 결속은 그대로다. DB 시계로 기록하므로 TypeScript는 5분까지의 시계 차이를 허용한다.
- `/api/cron/company-business-recheck`(defineRoute `auth:'cron'`, 매일 `40 15 * * *` UTC = 00:40 KST): `list_company_business_rechecks(100)`으로 확인이 가장 오래된 공개 미국 기업을 받아, 기업마다 SEC submissions JSON 한 번만(1.1초 간격, 본문 다운로드·모델 호출 없음) 읽는다. 최신 10-K/20-F(정정 포함, 수집과 같은 `latestSecAnnualFiling`) 접수번호가 저장된 `documentId`와 같으면 `record_company_business_recheck(...,'current')`로 확인 시각만 갱신한다. 더 새 연차보고서면 `'newer_annual_report'`, 티커가 그 발행사에서 빠졌으면 `'issuer_mapping_changed'`로 공개를 내리고(approval 비움, `state='queued'`, reason 기록, 감사 로그 `recheck:*`) 대기열로 되돌린다. 화면은 과거 설명을 되살리지 않고 ‘다시 확인 중’으로 보인다.
- SEC 장애·형식 오류는 아무것도 쓰지 않는다. 확인 시각이 늙어 14일이 지나면 조회가 스스로 보류한다. 180초 예산을 넘기면 다음 날 이어간다.
- 국내(DART) 공개 기업은 아직 재확인하지 않는다(TODO). 국내는 14일 뒤 자동 보류된다.

## CLI 배치 (`scripts/company-business-batch.cjs`, 로직 `src/lib/companyBusiness/batch.ts`)
```
node scripts/company-business-batch.cjs collect priority-us --dir <작업폴더>     # 또는 requeued-us, SYM1,SYM2 / 실패 재시도 --retry
node scripts/company-business-batch.cjs packets --dir <작업폴더>
node scripts/company-business-batch.cjs validate --dir <작업폴더>
COMPANY_BUSINESS_PUBLISH_CONFIRM=yes node scripts/company-business-batch.cjs publish --dir <작업폴더> [--limit N] [--retry]
node scripts/company-business-batch.cjs status --dir <작업폴더>
```
- `priority-us`는 `priority=0`이고 국내 코드가 아닌 작업, `requeued-us`는 재확인으로 내려간 미국 작업이다. 운영 DB를 `scripts/lib/joobi-db.cjs`(SSH, 읽기 전용)로 읽어 `<작업폴더>/<이름>.json`에 저장하고 다음 실행은 그 파일을 쓴다(새로 받으려면 파일 삭제).
- 25곳씩 `b001`, `b002`… 폴더로 나눈다. `evidence/<SYM>.json`(공식 원문 문단, 엔진 초안 지시문·스키마) → 초안 에이전트가 `drafts/<SYM>.json` → `packets`가 유효한 초안에만 `packets/<SYM>.json`(엔진 검수 지시문·스키마) → 다른 검수 에이전트가 `reviews/<SYM>.json`, 배치마다 `agents.json`에 `{"drafter":"…","reviewer":"…"}`(서로 달라야 함).
- `validate`는 validateDraft·validateReview·작성자≠검수자를 확인해 `progress.json`에 기업별 통과/실패와 입력 파일 지문을 남긴다. 파일이 그대로면 다시 평가하지 않는다.
- `publish`는 `COMPANY_BUSINESS_PUBLISH_CONFIRM=yes`가 없으면 아무것도 읽지 않고 거절한다. 통과 기업만, 검증 뒤 파일이 바뀌지 않았을 때만, 공개 직전에 SEC로 최신 연차보고서를 다시 확인하고(`sourceCheckedAt` 기록) 규칙을 다시 돌린 뒤 RPC를 호출한다. RPC는 `scripts/lib/joobi-db.cjs`로 운영 DB에서 직접 호출하므로 이 컴퓨터에 서비스 키가 필요 없다. `JOOBI_DB_TARGET=local`을 붙이면 로컬 시험 DB(`scripts/local-db.sh`)에만 공개한다.
- 모든 단계는 기업마다 진행 상황을 저장한다. 공개된 기업은 다시 건드리지 않고, 수집/공개 실패는 `--retry` 때만 다시 시도한다.

## 검증
- `src/__tests__/companyBusinessEngine.test.ts`: 원문변조·다른회사·날짜·인용·검수결속·부족한내용·체크포인트·실패재개·출처추출·ZIP제한.
- `src/__tests__/companyBusinessDelivery.test.tsx`: 공개자료 전달·철회 뒤정적설명부활금지·실제표현·만료·타기업분리.
- `python3 scripts/verify-business-engine-db.py`: 폐기PostgreSQL의권한·경합·lease·승인/철회·일한도·재실행무변경. 2026-12-09부터 세 마이그레이션을 모두 적용하고 AI 검수 공개(SQL·TypeScript 지문 일치 — 따옴표·역슬래시·탭·줄바꿈·제어문자·이모지·한글 포함, 변조·자기검수·추가 필드·검수 실패·인용 불일치·오래된 확인·lease·오래된 보고서 거절)와 재확인(14일 보류·확인 시각 갱신·새 보고서 철회·대기열 복귀·감사 로그)을 함께 검사한다.
- `src/__tests__/companyBusinessPublication.test.ts`: 신선도 규칙, ai-review 승인 조회, SEC 응답을 흉내 낸 재확인, 배치 실행기(확인 플래그 없는 공개 거절, 25곳 묶음, 재개, 자기검수 거절, 검증 뒤 파일 변경·새 연차보고서 거절).
- 결과와 운영 상태는 `artifacts/company-business-engine-20261101/`에 저장한다. 전체 준비도 검사와 실제 데이터 검증이 코드 테스트 통과와 동일하지 않음을 보고한다.

## 외부 자료
- SEC 개발/접근 정책: https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data
- OpenDART 원문 API: https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS001&apiId=2019003
- 사용 모델 단가: https://ai.google.dev/gemini-api/docs/pricing (2026-11-01 확인,기존0.10/0.40·0.30/2.50USD per million tokens 유지; 실제 비용과 예약 상한 구분)

## 2026-11-01 후속 실측
- 전체8020기업: 미국5337/국내2683. SEC 목록 단일일치5277, 분류충돌8, 현재목록미발견52, 국내키미설정2683. 목록일치가 원문/설명검수 완료는 아니다.
- 독립 유료호출 없는 실제미국보고서20건 수집검사10→18성공. XOM은현재발행사CIK에연차보고서없음, ASML은지원외통합보고서구성으로보류. 예전CIK/임의구간으로대체하지않았다. 상세 artifacts/company-business-completion-20261101/.
- 관리상태는수집/초안/모델검수/편집승인/현재공개를따로집계한다. 소스준비만으로공개율을높이지않는다.

## 일시 조회 실패
회사 설명 저장소가 일시적으로 응답하지 않으면 HTTP503·no-store로 반환한다. 실패를 정상 설명처럼 CDN에 보관하지 않는다. 화면은 과거 설명을 되살리지 않고 다시 불러오기 버튼으로 해당 설명만 재요청한다.

## 2026-11-03 Haiku 연결
- COMPANY_BUSINESS_PROVIDER=anthropic을 명시한 경우 직접 Anthropic API의 claude-haiku-5-5로 초안과 독립 검수를 실행한다. 키만으로 공급자를 바꾸거나 다른 모델로 조용히 대체하지 않는다. 같은 Haiku 모델의 별도 요청이며, 독립된 공급자 간 교차 검증으로 설명하지 않는다. 기존 공유 예산 예약·실사용 토큰 정산·편집 승인·시범 기한을 유지한다.
- 종목 질문도 AI_ANALYSIS_PROVIDER=anthropic 선택 시 Haiku 5.5를 사용하며 검수된 회사 자료와 실제 출처를 함께 전달한다. 회사 설명이 철회되거나 조회가 실패하면 과거 설명으로 되돌리지 않는다.
- 11월3일 읽기 확인 당시 실제 제어는 하루최대3건·호출당1건·09:20KST 예약, 시범만료11월14일17:00KST였다. 초기 v1 문단의 일2건은 당시 설정이며 전체 규모 처리량이 아니다. 이번 모델 연결에서 상한·예약·공개 조건을 바꾸지 않았다.
- 실제 API19회 예상비용0.020082달러. 질문 지침 수정 전후·검수 거절·남은 한계는 artifacts/claude-haiku-cost-20261103/REPORT.md 및 JSON 원본에 기록한다.

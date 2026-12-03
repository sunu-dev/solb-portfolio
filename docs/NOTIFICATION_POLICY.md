# SOLB PORTFOLIO 알림 정책 (Notification Policy)

**버전**: v1.0
**제정일**: 2026-05-02
**근거**: 9인 전문가 회의 (알림 UX, 행동심리, 모바일 푸시, 한국 핀테크 PM, 금융 규제, IA, 퍼포먼스, A11y, 리텐션)
**범위**: 본 문서가 알림 시스템의 단일 진실 원천(SSOT)이다. 코드와 본 문서가 충돌하면 **본 문서를 정답으로 간주**하고 코드를 갱신한다.

---

## 1. 핵심 원칙

1. **채널 분리**: 푸시는 "행동 요구", 인앱(사이드바/시트)은 "탐색", Dashboard 인라인은 "현재 상태(status)" — 셋은 다른 시스템.
2. **사용자 동의 우선**: 푸시는 명시적 동의 + 카테고리별 ON/OFF.
3. **알림 피로 방지**: 빈도 상한 + 자동 학습 억제.
4. **법적 안전**: 매수/매도 권유 어휘 금지, 모든 알림에 면책 1줄.
5. **Status ≠ Alert**: 대시보드 인라인 정보(시장현황·건강점수)는 알림 시스템 외부. 통합 금지.

---

## 2. 채널 매트릭스

| Alert 타입 (condition) | 카테고리 | 푸시 | 토스트 | 사이드바/시트 | 비고 |
|---|---|:---:|:---:|:---:|---|
| `stoploss-hit` | price | ✅ | ✅ | ✅ | severity 1 |
| `stoploss-pct` | price | ✅ | ✅ | ✅ | severity 1 |
| `target-hit` | price | ✅ | ✅ | ✅ | severity 1 |
| `target-return` | price | ✅ | ✅ | ✅ | severity 2 |
| `target-profit-usd` | price | ✅ | ✅ | ✅ | severity 2 |
| `target-profit-krw` | price | ✅ | ✅ | ✅ | severity 2 |
| `portfolio-down` | portfolio | ✅ | ✅ | ✅ | severity 1 |
| `daily-plunge` | market | ✅ | ✅ | ✅ | severity 2 |
| `stoploss-near` | price | ❌ | ✅ | ✅ | severity 2 |
| `target-near` | price | ❌ | ✅ | ✅ | severity 3 |
| `buy-zone` | price | ✅ | ✅ | ✅ | 사용자 명시 트리거(buyBelow) — 자산 변동 트리거에 준함 |
| `daily-surge` | market | ❌ | ✅ | ✅ | severity 4 |
| `zscore-extreme` | market | ❌ | ✅ | ✅ | severity 1-2 |
| `composite-*` | indicator | ❌ | ✅ | ✅ | 5종 복합 신호 |
| `below-avgcost` | portfolio | ❌ | ❌ | ✅ | severity 3 |
| `near-52w-low` | indicator | ❌ | ❌ | ✅ | severity 3 |
| `near-52w-high` | indicator | ❌ | ❌ | ✅ | severity 4 |
| `golden-cross` / `death-cross` | indicator | ❌ | ❌ | ✅ | severity 3 |
| `rsi-oversold` / `rsi-overbought` | indicator | ❌ | ❌ | ✅ | severity 3-4 |
| `bb-lower` / `bb-upper` | indicator | ❌ | ❌ | ✅ | severity 4 |
| `macd-bull` / `macd-bear` | indicator | ❌ | ❌ | ✅ | severity 3 |
| 모닝 브리프 | digest | ✅ (KST 7:00) | — | — | 별도 cron |
| 월말 D-3 리마인더 | digest | ✅ (KST 11:00) | — | — | 별도 cron |
| 배지·스트릭 | celebrate | — | ✅ | — | badgeChecker 별도 |

**설계 원칙**: 푸시는 **사용자 자산에 직접 영향을 주는 이벤트**(가격/포트폴리오)만. 시장 분석·기술지표는 인앱 한정 — 토스 패턴 차용.

---

## 3. 빈도·억제 정책

### 3.1 푸시 (Push)

- 종목당 24시간 내 **최대 3개**
- 신규 유저 7일 ramp-up:
  - D0~D6 (가입 후 7일 미만): **`stoploss-*` + `portfolio-down`만 푸시** (가장 긴급한 손실 보호 알림만)
  - D7+ (7일 경과): 정책상 push 허용된 모든 alertType (`isPushAllowed()`)
- 구현: `push_subscriptions.created_at` 기준 + `isPushAllowedForUser()` 게이트. 기기가 여러 대면 **가장 먼저 켠 기기** 시각(기기를 더 켜도 ramp-up이 다시 시작되지 않음)
- 무음 시간대: KST 22:00 ~ 07:00 (Settings 토글)
- **여러 기기 (2026-12-03)**: 푸시는 기기(브라우저 푸시 주소 `endpoint`)마다 켠다. `push_subscriptions`는 기기마다 1행(UNIQUE endpoint, migration 20261203000100)이고, 발송(이상 알림·아침/마감 요약·월말 D-3·가입 대기 입장 안내)은 `src/lib/pushDevices.ts`로 **그 계정의 기기 전체**에 보낸다.
  - 기기 하나라도 받으면 '보냄'으로 기록한다. 모든 기기가 일시 오류면 되돌려 다음 실행에 다시 보낸다. 결과를 모르는 기기(시간 초과)가 있으면 요약 알림은 다시 보내지 않는다(중복 방지).
  - 만료(404·410)된 기기는 그 주소의 행만 지운다. 같은 계정의 다른 기기는 그대로.
  - 끄기는 그 기기만 끈다. 로그아웃·계정 전환·탈퇴 때 그 기기의 구독을 끊는다(공용 PC에서 이전 계정의 보유 종목 알림이 오지 않게).
  - 같은 브라우저를 다른 계정이 켜면 그 기기는 새 계정으로 옮겨진다. 페이지를 열 때 이 브라우저의 구독을 지금 계정의 기기로 한 번 다시 저장한다.
  - 계정당 최대 10대 — 넘으면 가장 오래 갱신되지 않은 기기부터 정리.
  - 이전(~2026-12-02): 계정당 1행(UNIQUE user_id)을 덮어써 마지막에 켠 기기 하나만 받았다.

### 3.2 인앱 (사이드바/시트)

- 카테고리당 1일 **5개 상한**
- 7일 내 같은 종목·타입 3회 발생 시 **자동 학습 숨김**
- 총 알림 25개 상한 (severity 1-2는 예외 — 모두 표시)

### 3.3 토스트

- 화면 동시 **1개**
- **8초** 자동 닫힘 + 수동 dismiss (A11y: `role="status"`, `aria-live="polite"`)
- `channels`에 `'toast'` 포함된 **신규** 알림만 띄움 (이미 본 알림 / 학습 억제된 알림 제외)
- 토스트 표시 후 60초 쿨다운 (연속 토스트 폭주 방지)

### 3.4 스누즈 + 학습 통합

- 단일 함수 `suppressAlert(symbol, type, until?)`로 통합
- UI는 **"이 종목 이런 알림 그만보기"** 단일 버튼
- 시간 기반(스누즈 1h/3h/24h/장마감) + 횟수 기반(학습) 모두 같은 테이블에 기록

---

## 4. 컴플라이언스 정책 (자본시장법 회색지대 회피)

### 4.1 금지 어휘 (Forbidden Phrases)

다음 어휘는 알림 메시지에 **절대 사용 금지**. `validateAlertMessage()`가 빌드 시 검사.

- "지금 사세요", "지금 매수", "지금 매도"
- "매수하세요", "매도하세요"
- "매수 추천", "매도 추천", "추천 종목"
- "매수 타이밍", "매도 타이밍"
- "사야 한다", "팔아야 한다"
- "보장", "확실", "100%"

### 4.2 허용 어휘 (Allowed Phrases)

객관 사실 기반 표현은 OK:

- "MACD 골든크로스 발생", "RSI 30 진입", "52주 신저점 근접"
- "목표가 도달", "손절가 도달"
- "평소보다 N배 변동"
- "여러 지표가 동시에 변하고 있어요" (관찰 묘사)

### 4.3 면책 1줄 (Disclaimer)

모든 알림 카드 하단에 다음 문구를 **렌더링 레이어에서 강제 표시**:

> 본 알림은 정보 제공 목적이며, 투자 결정과 그 결과는 투자자 본인의 판단과 책임입니다.

- 알림 데이터(`Alert.detail`)에 박지 않고 **AlertCard·Toast·Push 템플릿에서 렌더 시 자동 첨부** (데이터 깨끗하게 유지).

### 4.4 송신 로깅

- 푸시 발송 시 `alert_log` 테이블에 `(user_id, type, message, channels, sent_at)` 1년 보관
- 분쟁 시 어떤 알림이 언제 갔는지 증거 확보

---

## 5. 사용자 컨트롤 (Settings)

| 항목 | 위치 | 디폴트 |
|---|---|---|
| 푸시 ON/OFF (**기기마다**) | Settings → 알림 | OFF (사용자가 명시 ON 후, 첫 7일 ramp-up 적용). 휴대폰·컴퓨터 각각 켠다 |
| 카테고리 ON/OFF (price/indicator/market/portfolio/celebrate/digest) | Settings → 알림 → 종류 | **모두 ON** (발견성 우선, 시끄러우면 사용자가 OFF) |
| 무음 시간대 (KST 22:00~07:00) | Settings → 알림 → 무음 | OFF |
| 종목별 음소거 | 종목 상세 → ⋯ → "알림 끄기" | — |
| 토스트 표시 ON/OFF | (카테고리 토글에 통합) | 카테고리별 |
| 모닝브리프 구독 | Settings → 알림 → 정기 | OFF |
| 월말 D-3 리마인더 구독 | Settings → 알림 → 정기 | OFF |

**디폴트 all-ON 결정**: 카테고리 prefs는 토스트·푸시 양쪽에 영향. 첫 7일은 푸시 ramp-up이 별도로 제한하므로(§3.1), prefs 디폴트까지 OFF로 가면 신규 유저가 알림 시스템의 가치를 못 느낌. 발견성 우선.

---

## 6. 비로그인 사용자

- **푸시 0** — 비로그인은 푸시 인프라 자체가 작동하지 않음 (subscription 저장 불가)
- 인앱(사이드바/시트/토스트)은 정상 작동
- "로그인하면 푸시 받기" 유도 카드 노출 (모닝브리프 권장)

---

## 7. 모바일/iOS 한계 + 이메일 백업

- iOS Safari Web Push는 **PWA 설치 시에만** 작동 (홈 화면 추가 필수)
- 일반 모바일 웹 사용자(아이폰)는 푸시 도달률 0
- **PWA 설치 가이드 카드** 인앱 노출 (Phase 2 ④, 완료)
- **이메일 백업 채널** (Phase 3 ④, 완료):
  - 송신: Resend (`@resend SDK`, `RESEND_API_KEY` + `EMAIL_FROM` 환경변수)
  - 옵트인: 로그인 + Settings에서 "이메일 받기" 토글 (디폴트 OFF, GDPR 준수)
  - 대상: 모닝브리프 한정 (Phase 4에서 D-3 리마인더로 확장 검토)
  - 면책 강제: `sendEmail()`이 본문 끝에 `DISCLAIMER` 자동 첨부 (정책 §4.3)
- 카카오톡 알림톡/SMS 백업 채널은 Phase 5 보류 (비용 발생)

---

## 8. Status vs Alert 구분

**Status (대시보드 인라인 — 알림 시스템 외부)**:
- 시장 현황 (상승/하락)
- 상승 1위 / 하락 1위 종목
- 건강점수 (25/100)
- 진행 중 이벤트 타임라인

→ 항상 노출, dismiss 불가, 데이터 변할 때마다 자동 갱신

**Alert (알림 시스템)**:
- delta 이벤트 (가격 변화, 신호 발생, 목표 도달)

→ dismiss 가능, 스누즈 가능, 학습 억제 가능

**진입점 통합**: Dashboard 상단에 "최근 알림 1줄 미리보기" 슬롯 — severity 3+ 미해제 알림 1건만 미리보기, 클릭 시 사이드바 펼침. (통합 X, 진입점만 추가)

---

## 9. 접근성 (A11y)

- 토스트: `role="status"`, `aria-live="polite"`, 8초 + 수동 닫기
- 알림 카드: 색상에만 의존 금지 — `위험` 뱃지는 **빨강 + "위험" 텍스트 + 🔴 아이콘**
- Header 알림 벨: 카운트 숫자 + `aria-label="미확인 알림 N건"`
- 푸시 본문: 시각 의존 어휘 금지 ("빨간색 신호" 같은 표현 X)

---

## 10. 구현 단계

### Phase 1 (완료 — 2026-05-02)

- [x] 본 정책 문서 작성 (SSOT 확립)
- [x] `Alert` 인터페이스에 `channels`, `category` 필드 추가
- [x] `ALERT_POLICY` 정책 맵 추가 (condition → channels/category)
- [x] `src/utils/alertCompliance.ts` 신규 — `FORBIDDEN_PHRASES`, `validateAlertMessage()`, `DISCLAIMER`
- [x] `makeAlert()`에 컴플라이언스 검사 통합
- [x] `AlertCard.tsx` 하단 면책 문구 렌더
- [x] `ToastAlert.tsx` 8초 + `aria-live="polite"` + 면책 문구 + channels 기반 필터

### Phase 2 (완료 — 2026-05-02)

- [x] `config/alertPolicy.ts` 분리 — client/server 공유 SSOT
- [x] 푸시 cron(`/api/cron/check-alerts`)을 `isPushAllowed()` 인지하도록 정렬
  - `buy-zone`은 사용자 명시 트리거(buyBelow)이므로 push 허용으로 정책 갱신 (자산 변동 트리거에 준함)
- [x] `alertSuppress.ts` 통합 facade — `isSuppressed()` + `suppressAlert()` 단일 API
- [x] `alertPrefs.ts` + Settings에 카테고리 ON/OFF 토글 + 무음 시간대 (KST 22:00~07:00)
- [x] PWA 설치 유도 카드 (iOS Safari 가이드 + Android Chrome 자동 프롬프트)
- [x] `alert_log` Supabase 테이블 + 푸시 송신 로깅 (sent / failed / expired_subscription)
- [x] Dashboard 상단 "최근 알림 미리보기" 슬롯 (severity 1~2 top 1건, 클릭 시 알림 시트 오픈)

### Phase 3 (완료 — 2026-05-02)

- [x] 푸시 신규 유저 7일 ramp-up (`isPushAllowedForUser` + `push_subscriptions.created_at`)
  - D0~D6: stoploss-* + portfolio-down 만 푸시
  - D7+: 정책상 push 허용된 모든 alertType
- [x] 빌드 차단 컴플라이언스 검사 — `scripts/lint-alerts.mjs` + `prebuild` 훅
- [x] alert_log 1년 경과분 자동 cleanup — `cleanup-pii` cron에 통합
- [x] 모닝브리프 이메일 백업 채널 — Resend wrapper + 옵트인 토글 + cron 통합
  - `email_subscriptions` 테이블 (RLS, 본인 행만)
  - `/api/email/morning-brief` (GET/POST/DELETE)
  - SettingsPanel에 토글 UI

### Phase 4 (완료 — 2026-05-02)

- [x] 이메일 unsubscribe 링크 — RFC 8058 1-click compliant
  - `utils/unsubscribeToken.ts` — HMAC-SHA256 stateless 토큰 (DB 조회 없음)
  - `/api/email/unsubscribe` GET은 확인 화면만(해지 안 함) → 버튼 POST로 해지, 메일 클라이언트 1-click은 POST로 바로 해지 (2026-12-02: 미리보기·자동 열람으로 해지되던 문제 수정, 실패는 4xx/5xx)
  - sendEmail()이 `List-Unsubscribe` + `List-Unsubscribe-Post` 헤더 자동 첨부
  - 본문 푸터에 unsubscribe 링크 자동 첨부
- [x] 월말 D-3 리마인더 이메일 백업
  - `email_subscriptions.monthly_d3_enabled` 컬럼 추가 (morning_brief와 독립 토글)
  - `/api/email/monthly-d3` (GET/POST/DELETE)
  - monthly-d3-reminder cron이 push + email 양 채널로 발송
  - SettingsPanel에 두 토글 통합 UI (재사용 EmailSubscriptionToggle 컴포넌트)
- [x] 모닝브리프 HTML 템플릿 — 토스 톤
  - `utils/emailTemplates.ts` — 인라인 CSS, 모바일 호환
  - 손익 색상(빨강/파랑), 챔피언 종목 강조, CTA 버튼

### Phase 5 (보류)

- [ ] 푸시 송신 실패 시 자동 이메일 retry (현재는 두 채널 독립 — 명시 동의 후에만 이메일)
- [ ] 카카오톡 알림톡 (비용 발생 — 매출 단계 검토)
- [ ] 빌드 시 컴플라이언스 검사를 GitHub Actions CI로 (현재는 prebuild 로컬)

---

## 부록 A — 9인 전문가 회의 요약

| # | 전문가 | 핵심 입장 |
|---|---|---|
| 1 | 알림 UX | 채널 엄격 분리 (푸시=행동요구 / 인앱=탐색 / 대시보드=상태) |
| 2 | 행동심리/알림피로 | 카테고리당 1일 N개 상한, 학습 기반 자동 억제 필수 |
| 3 | 모바일 푸시 UX | iOS는 PWA만 — 도달률 한계, 백업 채널 검토 |
| 4 | 한국 핀테크 PM | 자산 변동 트리거만 푸시 (토스 패턴) |
| 5 | 금융 규제 | 매수/매도 권유 어휘 금지, 면책 1줄 강제 |
| 6 | IA | Status ≠ Alert, 통합 금지, 진입점만 추가 |
| 7 | 퍼포먼스/비용 | 크론·푸시 비용 안전, DB 인덱스 검토 필요 |
| 8 | A11y | 색상 의존 금지, 토스트 8초 + 수동 dismiss |
| 9 | 리텐션 PM | 푸시 ON = +40% D30 리텐션, 단 7일 ramp-up 필수 |

크로스 토론에서 합의된 5건은 본 문서 §3, §4, §5, §7, §8에 반영됨.

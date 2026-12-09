// ==========================================
// ALERT COMPLIANCE — 자본시장법 회색지대 회피 정책
// ==========================================
//
// 정책 SSOT: docs/NOTIFICATION_POLICY.md §4
//
// 본 모듈은 알림 메시지·디테일에서 매수/매도 권유로 해석될 수 있는
// 어휘를 차단하고, 모든 사용자 노출 표면(AlertCard, Toast, Push)에
// 면책 문구를 강제 첨부하기 위한 단일 진실 원천이다.

/** 절대 금지 어휘 — validateAlertMessage()가 검출 시 violation 반환
 *
 * 분류:
 * - 매매 권유 직접 표현
 * - 수익 보장 표현
 * - "특정성"을 갖는 추천 표현 (자본시장법 회피 — 9인 패널 법무 의견)
 *   "당신에게 추천" 류는 개인 맞춤 자문으로 해석될 수 있어 위험
 */
export const FORBIDDEN_PHRASES: readonly string[] = [
  // 매매 권유 (기존)
  '지금 사세요',
  '지금 매수',
  '지금 매도',
  '매수하세요',
  '매도하세요',
  '매수 추천',
  '매도 추천',
  '추천 종목',
  '매수 타이밍',
  '매도 타이밍',
  '사야 한다',
  '팔아야 한다',
  '사야합니다',
  '팔아야합니다',
  // 수익 보장 (기존)
  '확실한 수익',
  '수익 보장',
  '100% 보장',
  '반드시 오릅니다',
  '반드시 떨어집니다',
  // 개인 맞춤 추천 — 유사투자자문업 신호 (2026-05-15 추가, 법무 패널 의견)
  '당신에게 추천',
  '당신에게 맞춤',
  '맞춤 추천',
  '회원님께 추천',
  '회원님께 맞춤',
  '귀하에게 추천',
  '나에게 맞는 종목',
  // 단일종목 레버리지 권유 — 2026-05-27 KRX 상장 대응 (자본시장법 §57·금소법 광고규제)
  '레버리지 추천',
  '레버리지 매수',
  '인버스 추천',
  '인버스 매수',
  '곱버스 추천',
  '곱버스 진입',
  '2배 수익',
  '2배 레버리지 추천',
  '단일종목 2배 추천',
  // 연관 종목 도입 사전 준비 — 2026-05-28 8인 패널 법무 P0 (V1.2 알고리즘 도입 전 박제)
  // "인기 종목"·"같이 사는"·"함께 매수"는 군중 추종 유도 시그널 → 매수 권유로 해석 가능
  '인기 종목',
  '같이 사는',
  '함께 매수',
  // 소프트 매매 방향 — 2026-05-30 방향 중립화. AI가 OVERRIDE 어기고 흘릴 수 있는 비-정형 방향 동사.
  // (주비는 매매 방향 0 관리·해설 도구 — 모든 종목 공통)
  '비중을 줄이세요',
  '비중을 늘리세요',
  '담으세요',
  '정리하세요',
  '갈아타세요',
  '손절하세요',
  // 2026-12-02: 급락 알림이 '손절 라인을 점검하세요'로 행동을 지시하던 회귀 방지.
  '손절 라인을 점검',
  // 2026-12-03: 지표 알림이 쓰던 앞일 단정·행동 지시 표현(차트 지표 하나로 방향을 말하지 않는다).
  '모멘텀이 강해지고',
  '힘이 세지는 신호',
  '조정이 올 수 있어요',
  '리밸런싱을 검토하세요',
  '수익 실현하세요',
  '물타기',
];

/** 사용자 노출 면책 문구 — AlertCard·Toast·Push 템플릿이 첨부 */
export const DISCLAIMER =
  '본 알림은 정보 제공 목적이며, 투자 결정과 그 결과는 투자자 본인의 판단과 책임입니다.';

/** 짧은 변형 — 푸시 body 등 공간 제약 시 */
export const DISCLAIMER_SHORT = '정보 제공용. 투자 판단은 본인 책임.';

/**
 * 시차 digest 전용 '자기한계 선언형' 면책 — Robinhood Cortex 패턴 차용.
 *
 * 일반 DISCLAIMER(결과 책임)에 더해 "주비는 회원님의 투자 목표·위험 성향·투자 기간을
 * 알지 못하므로 자문·로보어드바이저가 아니다"라는 자기 한계를 명시한다. 개인화가 강한
 * digest(보유 종목 기반 해설)일수록 본문 스스로 '개별 맞춤 자문이 아님'을 증명하는
 * 면책 증거력이 핵심이기 때문이다.
 * SSOT: docs/PERSONALIZED_DIGEST_SPEC.md §3. 최종 문구는 약관 v4 변호사 검토 묶음 확정.
 */
export const DISCLAIMER_DIGEST =
  '주비는 회원님의 투자 목표·위험 성향·투자 기간을 알지 못하므로 투자자문·로보어드바이저가 아니며, 본 요약은 보유 종목의 현황·정보 제공 목적입니다. 투자 판단과 그 결과는 본인 책임입니다.';

export interface ComplianceViolation {
  phrase: string;
  field: 'message' | 'detail';
  context: string;
}

/**
 * 알림 메시지·디테일에 금지 어휘가 포함됐는지 검사.
 * dev에서는 console.warn, prod에서는 silent (메시지는 그대로 통과).
 * 빌드 타임 검사가 필요하면 `npm run lint:alerts` 같은 스크립트로 별도 추출.
 */
export function validateAlertMessage(
  message: string,
  detail: string,
): ComplianceViolation[] {
  const violations: ComplianceViolation[] = [];

  for (const phrase of FORBIDDEN_PHRASES) {
    if (message.includes(phrase)) {
      violations.push({ phrase, field: 'message', context: message });
    }
    if (detail.includes(phrase)) {
      violations.push({ phrase, field: 'detail', context: detail });
    }
  }

  if (violations.length > 0 && process.env.NODE_ENV !== 'production') {
    for (const v of violations) {
      console.warn(
        `[ALERT COMPLIANCE] 금지 어휘 검출: "${v.phrase}" in ${v.field} — "${v.context}"`,
      );
    }
  }

  return violations;
}

// ==========================================
// AI RESPONSE SANITIZER — Gemini/Claude 응답 후처리
// ==========================================
//
// 정책 SSOT: docs/ALGORITHM_REVIEW.md §4 (결정적 결함 #2 대응)
//
// AI 응답에 FORBIDDEN_PHRASES가 섞여 나올 수 있어, 응답을 사용자에게
// 노출하기 전 자동으로 안전한 표현으로 교체한다. ai-analysis 등
// AI 응답 라우트에서 사용.

/** 금지 어휘 → 안전 대체 표현 매핑 */
export const SAFE_REPLACEMENTS: Record<string, string> = {
  '지금 사세요': '지금 관찰해보세요',
  '지금 매수': '지금 관찰',
  '지금 매도': '지금 점검',
  '매수하세요': '관찰해보세요',
  '매도하세요': '점검해보세요',
  '매수 추천': '관찰 후보',
  '매도 추천': '점검 후보',
  '추천 종목': '관찰 후보 종목',
  '사야 한다': '관찰할 만하다',
  '팔아야 한다': '점검할 만하다',
  '사야합니다': '관찰해볼 수 있어요',
  '팔아야합니다': '점검해볼 수 있어요',
  // 단일종목 레버리지 권유 — 안전 대체
  '레버리지 추천': '레버리지는 단기 트레이딩 도구',
  '레버리지 매수': '레버리지는 단기 트레이딩 도구',
  '인버스 추천': '인버스는 헤지 도구',
  '인버스 매수': '인버스는 헤지 도구',
  '곱버스 추천': '곱버스는 단기 헤지 도구',
  '곱버스 진입': '곱버스는 단기 헤지 도구',
  '2배 레버리지 추천': '2배 레버리지는 단기 트레이딩 도구',
  '단일종목 2배 추천': '단일종목 2배는 분석 대상 아님',
};

/**
 * Promises and timing calls have no safe rewording: '100% 보장' became '높은 가능성' and
 * '반드시 오릅니다' became '오를 가능성이 있어요', which are forecasts themselves (2026-12-09 audit).
 * Their sentences are dropped instead.
 */
const DROP_SENTENCE = new Set(['확실한 수익', '수익 보장', '100% 보장', '반드시 오릅니다', '반드시 떨어집니다', '매수 타이밍', '매도 타이밍', '2배 수익']);

export interface SanitizeResult {
  text: string;
  replaced: string[];  // 처리된 어휘 목록 (교체 + 드롭, audit용)
  dropped: string[];   // 안전 대체어가 없어 문장째 제거된 어휘
}

/**
 * AI 응답 텍스트의 금지 어휘를 안전한 표현으로 자동 교체.
 *
 * @param raw AI 원본 응답 (JSON 문자열 또는 일반 텍스트)
 * @returns 교체된 텍스트 + 교체 기록
 */
/**
 * 긴 문구 우선 검사 순서.
 *
 * FORBIDDEN_PHRASES에는 서로 겹치는 항목이 있다(예: '레버리지 추천' ⊂ '2배 레버리지 추천').
 * 선언 순서대로 돌면 짧은 쪽이 먼저 매칭돼 긴 문구를 부숴버리고, 감사 기록(replaced)에는
 * 모델이 실제로 낸 문구가 아니라 짧은 쪽이 남는다. 길이 내림차순으로 훑어 최장 일치를 보장한다.
 */
const PHRASES_LONGEST_FIRST: readonly string[] =
  [...FORBIDDEN_PHRASES].sort((a, b) => b.length - a.length);

export function sanitizeAiOutput(raw: string): SanitizeResult {
  let text = raw;
  const replaced: string[] = [];
  const dropped: string[] = [];

  for (const phrase of PHRASES_LONGEST_FIRST) {
    if (!text.includes(phrase)) continue;

    if (DROP_SENTENCE.has(phrase)) {
      text = dropSentencesContaining(text, phrase);
      dropped.push(phrase);
      continue;
    }
    const mapped = SAFE_REPLACEMENTS[phrase];
    if (mapped !== undefined) {
      // 한국어 단어 경계 (공백·구두점) 고려 — String.prototype.replaceAll 전역
      text = text.split(phrase).join(mapped);
      replaced.push(phrase);
      continue;
    }

    // 매핑이 없는 문구 — '매수/매도/사야/팔아야' 토큰이 들어 있으면 그 토큰만 중립화한다.
    const tokenNeutralized = phrase.replace(/매수|매도|사야|팔아야/g, '관찰');
    if (tokenNeutralized !== phrase) {
      text = text.split(phrase).join(tokenNeutralized);
      replaced.push(phrase);
      continue;
    }

    // 매핑도 없고 토큰 치환도 no-op인 경우(유사투자자문 신호·군집 유인·소프트 방향 동사 등).
    // 예전에는 `safe === phrase`라 split/join이 아무것도 바꾸지 않았는데도 replaced에 기록돼
    // '정화됨'으로 보이면서 원문이 그대로 나갔다. 문장 단위로 **드롭**한다 —
    // gateDigestNote·gateTaxAdvice와 같은 원칙(잘못된 문장보다 없는 편이 안전),
    // governAiAnalysisReport의 '문장 통째 제거'와 같은 처리.
    text = dropSentencesContaining(text, phrase);
    dropped.push(phrase);
  }

  if ((replaced.length > 0 || dropped.length > 0) && process.env.NODE_ENV !== 'production') {
    if (replaced.length > 0) {
      console.warn(`[AI SANITIZE] ${replaced.length}개 금지 어휘 교체:`, replaced.join(', '));
    }
    if (dropped.length > 0) {
      console.warn(`[AI SANITIZE] ${dropped.length}개 금지 어휘 문장 드롭:`, dropped.join(', '));
    }
  }

  return { text, replaced: [...replaced, ...dropped], dropped };
}

/**
 * 금지 문구가 들어 있는 문장만 제거한다.
 *
 * 문장 경계: `.`·`!`·`?`·`。`·개행. 경계가 전혀 없는 짧은 라벨(예: 카드 제목)이면
 * 문자열 전체가 위반이므로 빈 문자열을 돌려준다 — 부분만 남겨 오독되는 편보다 안전하다.
 */
function dropSentencesContaining(text: string, phrase: string): string {
  const parts = text.split(/(?<=[.!?。\n])/);
  if (parts.length === 1) return '';
  const kept = parts.filter(p => !p.includes(phrase));
  return kept.join('').trim();
}

/**
 * AI 응답 JSON 객체의 모든 string 필드를 재귀적으로 sanitize.
 * 멘토 보고서(keyAdvice, mentorVerdict, conclusion.desc 등) 일괄 처리용.
 */
export function sanitizeAiObject<T>(obj: T): { result: T; replacedTotal: number } {
  let replacedTotal = 0;

  function walk(node: unknown): unknown {
    if (typeof node === 'string') {
      const { text, replaced } = sanitizeAiOutput(node);
      replacedTotal += replaced.length;
      return text;
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node)) out[k] = walk(v);
      return out;
    }
    return node;
  }

  const result = walk(obj) as T;
  return { result, replacedTotal };
}

// ==========================================
// DIGEST EXPLANATION GATE — 시차 digest '왜 움직였나' 사후 해설 전용
// ==========================================
//
// SSOT: docs/PERSONALIZED_DIGEST_SPEC.md §2(c)
//
// digest 사후 해설은 '과거 사실·비단정'에만 머물러야 한다(§6). 인과 단정·미래 단정은
// 토스 2026-01 환각사고(상관→인과 비약)의 정확한 실패 모드다. 단 이 어휘들('때문에' 등)은
// 일반 알림·UI 카피에선 정상적으로 흔히 쓰이므로 글로벌 FORBIDDEN_PHRASES(런타임 전역
// 검사)에 넣으면 과차단된다. 그래서 digest 해설 텍스트에만 적용하는 별도 게이트로 분리한다.
// 정책: 검출 시 '교체'가 아니라 '해설 자체를 드롭(omit)' — 잘못된 인과 한 줄보다 무(無)가 안전.

const DIGEST_CAUSAL_FORBIDDEN: readonly string[] = [
  // 인과 단정
  '때문에', '때문입니다', '때문이에요',
  '덕분에', '덕분입니다',
  '영향으로 상승', '영향으로 하락', '여파로',
  '로 인해', '으로 인해',
  // 확신 부사
  '확실히', '분명히', '반드시', '틀림없이',
  // 미래 단정 (방향 시그널로 읽힘)
  '오를 것', '내릴 것', '상승할 것', '하락할 것', '급등할', '급락할',
];

export interface DigestGateResult {
  /** 게이트를 통과한 안전 해설 (드롭되면 null) */
  note: string | null;
  /** 드롭 사유 (감사·로깅용, 통과 시 null) */
  droppedFor: string | null;
}

/**
 * digest 사후 해설(1~2문장)을 §6 안전 게이트에 통과시킨다.
 * - 글로벌 FORBIDDEN_PHRASES(방향·추천 권유) 검출 → 드롭
 * - DIGEST_CAUSAL_FORBIDDEN(인과·미래 단정) 검출 → 드롭
 * - 통과 시 원문 그대로 반환 (비단정 서술은 안전)
 *
 * fail-safe: 의심되면 드롭한다. 해설 없음(델타 숫자만)이 잘못된 인과보다 안전하다.
 */
export function gateDigestNote(raw: string): DigestGateResult {
  const text = (raw || '').trim();
  if (!text) return { note: null, droppedFor: 'empty' };
  for (const p of FORBIDDEN_PHRASES) {
    if (text.includes(p)) return { note: null, droppedFor: `forbidden:${p}` };
  }
  for (const p of DIGEST_CAUSAL_FORBIDDEN) {
    if (text.includes(p)) return { note: null, droppedFor: `causal:${p}` };
  }
  return { note: text, droppedFor: null };
}

// ==========================================
// TAX COPY GATE — 세무사법 경계 (해외주식 양도세 계산·정리 도구 전용)
// ==========================================
//
// SSOT: docs/TAX_PIVOT_MVP_SPEC.md §법무, docs/legal-review/LEGAL_CONSULTATION_TAX.md.
//
// 세무사법 위반 회피 = 자본시장법 §6만큼 중요. 두 축:
//  - §20③(2026.1.2 시행): 무자격자의 세무대리 '오인 표시·광고'만으로 형사처벌(1년/1천만).
//    → 우리가 '대리·대행·상담·자문'한다는 인상을 주는 표현 차단.
//  - §2 4호: 세무상담·자문은 세무사 독점. AI가 '이렇게 팔아 절세하세요'식 맞춤 처방 누출 금지
//    (방향0 OVERRIDE 누출과 동일 실패 모드).
//
// ⚠️ 의도적 제외: '세무사'·'환급'·'절세' 단독은 차단하지 않는다 — '세무사 확인 권유'(전문가 위임)·
//    '예상 환급·절세 여력'(중립 정보)은 오히려 안전한 카피라 과차단하면 안 된다.
//    위험한 '주장(우리가 해준다)' 표현만 타깃한다.
export const TAX_FORBIDDEN_PHRASES: readonly string[] = [
  // 세무대리·대행 오인 (§20③)
  '세무대리', '세무 대리', '신고대행', '신고 대행', '신고를 대행', '대신 신고', '신고 대신',
  '기장대행', '기장 대행', '대신 신고해', '신고해드',
  // 세무상담·자문 독점 (§2 4호)
  '세무상담', '세무 상담', '세무자문', '세무 자문', '세무 컨설팅',
  // 절세 '전문/컨설팅' = 전문성 주장 (단순 '절세' 정보는 허용)
  '절세전문', '절세 전문', '절세 컨설팅', '절세 상담',
  // 환급 '대행' 주장 (단순 '환급' 정보는 허용)
  '환급해드', '환급받아드', '세금 돌려드',
  // 네이밍 — 세무 맥락 '비서'(§20③ 오인 소지). spec: '양도세 계산기'로 리네이밍.
  '세무 비서', '세무비서',
];

/**
 * 세무 사후 해설·안내 텍스트를 세무사법 게이트에 통과시킨다(향후 AI 세무 출력용 — 현재 미배선).
 * gateDigestNote와 동형. 방향0(FORBIDDEN_PHRASES) + 세무대리·상담 주장(TAX_FORBIDDEN_PHRASES)
 * 검출 시 드롭(fail-safe). 잘못된 세무 주장보다 무(無)가 안전.
 */
export function gateTaxAdvice(raw: string): { text: string | null; droppedFor: string | null } {
  const text = (raw || '').trim();
  if (!text) return { text: null, droppedFor: 'empty' };
  for (const p of FORBIDDEN_PHRASES) {
    if (text.includes(p)) return { text: null, droppedFor: `forbidden:${p}` };
  }
  for (const p of TAX_FORBIDDEN_PHRASES) {
    if (text.includes(p)) return { text: null, droppedFor: `tax:${p}` };
  }
  return { text, droppedFor: null };
}

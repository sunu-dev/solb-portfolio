/**
 * 설명 이어 읽기 전수 점검 (2026-12-14).
 * 무작위 걷기는 경로 하나만 보므로 확인할 때마다 처음 보는 조합에서 새 문제가 나왔다.
 * 여기서는 종목 상세에서 여는 것과 같은 조건으로 시작해 화면에 보이는 '다음'·'함께' 버튼을 모두 눌러 본다.
 *  - 산업 설명: 산업 이야기에 등록된 회사 전부, 깊이 7
 *  - 상품 이해: ETF 목록 전부, 질문을 모두 읽을 때까지
 * 운영 서버에는 접속하지 않는다. prebuild에서 npm test 다음 단계(npm run test:explanations)로 따로 돌며, 규칙 위반이 새로 생기면 실패한다.
 *
 *   EXPLANATION_AUDIT_RUN=1 EXPLANATION_AUDIT=1 npx vitest run src/__tests__/explanationGraphAudit.test.ts   # 보고서도 남긴다
 * 보고서: artifacts/explanation-walks/graph-audit-YYYY-MM-DD.txt, fund-audit-YYYY-MM-DD.txt (커밋하지 않는다)
 */
import { describe, expect, it } from 'vitest';
import { auditIndustry, save } from './explanationAuditShared';

describe('설명 이어 읽기 전수 점검', () => {
  it('산업 설명: 모든 회사에서 버튼으로 갈 수 있는 경로에 새 규칙 위반이 없다', () => {
    const { f, header } = auditIndustry();
    save('graph-audit', f.report('산업 설명 이어 읽기 전수 점검', header));
    expect(f.blocking()).toEqual([]);
  }, 300_000);

});

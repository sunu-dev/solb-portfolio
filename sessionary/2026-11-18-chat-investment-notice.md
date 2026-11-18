# 2026-11-18 - 챗봇 투자 정보 안내

## 작업 요약
- 사용자: 챗봇 이용 시 매수·매도를 권하지 않는다는 안내 필요성 제기.
- 공통 AskJoobi 입력창 아래 상시 문구: 주비는 투자 이해를 돕는 참고 정보를 제공해요. 특정 종목의 매수·매도를 권유하거나 수익을 보장하지 않아요.
- 전송 안내 상세에 매매 시점 비권유/원금·수익 비보장/AI 오류 가능성과 출처·기준시각 확인 안내 추가.
- 기존 assistantIntent 등에서 매매지시·수익약속 금지 확인. 실제모델검증/프롬프트변경 없음.
- ESLint/UI·한국어게이트/관련34검사/git diff --check 통과. 390px안내38px/입력창44px 모두 화면 내 확인. 캡처 /private/tmp/joobi-investment-notice-mobile.png.

## 결정사항
- 별도 동의 체크박스나 답변마다 반복하는 경고를 추가하지 않고 입력창 공통 안내 사용.
- 법적 면책이나 규제 충족을 보장하는 문구로 소개하지 않음.
- 초기 로컬 검수 후 사용자 커밋·운영배포 지시로 5bccae2 커밋/push 완료. 로컬서버 종료.

## 미해결 TODO
- 운영반영 완료. 사용자 실제 이용 검수는 별도.

## 다음 세션 진입점
- src/components/learning/AskJoobi.tsx composerInfo와 privacyCopy.

## 운영 배포 검증
- 5bccae2 / dpl_7siHacmeKkJjRbvNw93FHtbV33qn READY, joobi.kr alias 확인.
- 운영390px 입력창44px/안내38.4px 모두 화면 안, 상세 안내 문구 확인. /private/tmp/joobi-investment-notice-production.png 검수.
- CI44271110255 타입·게이트·테스트 및 프로덕션 빌드 success.
- 최근5분 FRED DFEDTARL 캐시 재검증 timeout1건. /api/economic-events 재조회200. 이번 안내 변경과 별도, 반복 시 외부응답 지연 추적.
- 유료AI호출·DB변경 없음. 제품push완료, 배포결과 문서는 후속로컬커밋만 진행.

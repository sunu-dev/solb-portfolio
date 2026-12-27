import { ECON_EDUCATION, RATE_STORIES, type ImpactStory } from './economicEducation';
import type { ReleaseSlug } from './publicCalendar';

/**
 * 공개 발표 일정 화면의 글. 순서는 docs/JOOBI_EXPLANATION_PRINCIPLES.md를 따른다(뜻 → 사건 → 전달 과정 → 내 투자).
 * 전달 과정과 예시는 앱에 있던 글(economicEducation)을 그대로 쓰고, 여기에는 일정을 찾는 사람이 묻는 것을 더한다.
 * 사실은 2026-12-27에 발표 기관 원문으로 확인했다(각 화면 아래 출처).
 */
export interface QnA { question: string; answer: string }
export interface SourceLink { label: string; url: string }
export interface FlowStory { title?: string; story: ImpactStory }

export interface ReleaseCopy {
  /** 목록·메뉴에서 부르는 짧은 이름. */
  name: string;
  /** 제목. 앞에 '2027년 '이 붙는다. */
  heading: string;
  /** 검색 결과 제목. 앞에 '2027년 '이 붙는다. */
  metaTitle: string;
  /** 검색 결과 설명. days는 그해 날짜를 이은 글. */
  metaDescription: (year: number, days: string, count: number) => string;
  lead: string;
  /** 목록 카드에 한 줄로 붙는 설명. */
  blurb: string;
  why: string;
  flowTitle: string;
  flows: FlowStory[];
  watch: { title: string; body: string }[];
  mine: string;
  trendTitle: string;
  trendNote: string;
  resultHead: string;
  subjectHead?: string;
  faqs: QnA[];
  ask: string;
  sources: SourceLink[];
}

export const RELEASE_COPY: Record<ReleaseSlug, ReleaseCopy> = {
  'us-cpi': {
    name: '미국 CPI',
    heading: '미국 CPI 발표일',
    metaTitle: '미국 CPI 발표일 — 한국시간 일정과 결과',
    metaDescription: (year, days, count) => `${year}년 미국 소비자물가지수(CPI) 발표일 ${count}번을 한국시간으로 모았어요. ${days}. 겨울에는 밤 10시 30분, 서머타임에는 밤 9시 30분에 나와요.`,
    lead: '소비자물가지수(CPI)는 미국 사람들이 사는 물건과 서비스의 값이 얼마나 올랐는지 보여주는 숫자예요. 미국 노동통계국이 매달 한 번 발표해요.',
    blurb: '미국 물가가 1년 전보다 얼마나 올랐는지',
    why: '물가가 빠르게 오르면 미국 중앙은행인 연준이 금리를 올리거나 높은 채로 오래 둘 수 있어요. 금리가 달라지면 회사가 돈을 빌리는 비용과 주식의 값을 매기는 기준도 달라져요. 그래서 발표 직후에 주가와 환율이 크게 움직이는 날도 있어요.',
    flowTitle: '물가가 빠르게 오르면 어떤 일이 이어질까요?',
    flows: [{ story: ECON_EDUCATION.cpi.story }],
    watch: [
      { title: '전체 물가와 근원 물가', body: '근원 물가는 값이 자주 크게 움직이는 식품과 에너지를 뺀 숫자예요. 두 숫자가 다르게 움직였다면 기름값이나 먹거리 때문인지 살펴봐요.' },
      { title: '1년 전과 비교, 한 달 전과 비교', body: '뉴스 제목에 나오는 3%대 숫자는 보통 1년 전 같은 달과 비교한 값이에요. 한 달 전과 비교한 값은 0%대로 훨씬 작게 나와요.' },
      { title: '시장이 미리 예상한 숫자', body: '같은 숫자라도 예상보다 높았는지 낮았는지에 따라 시장의 반응이 달라질 수 있어요.' },
    ],
    mine: '모든 종목이 같은 방향으로 움직이지는 않아요. 빌린 돈으로 공장을 짓는 회사, 값을 올려도 손님이 줄지 않는 회사, 쌓아 둔 현금이 많은 회사는 같은 물가 숫자에도 다르게 움직일 수 있어요.',
    trendTitle: '최근 1년 동안의 물가 상승률',
    trendNote: '1년 전 같은 달과 비교한 비율이에요. 계절 영향을 고치지 않은 공식 지수로 계산했고, 나중에 고쳐진 숫자가 들어 있을 수 있어요.',
    resultHead: '1년 전보다',
    subjectHead: '어느 달 물가',
    faqs: [
      { question: '왜 어떤 달은 밤 9시 30분이고 어떤 달은 10시 30분인가요?', answer: '미국이 봄부터 가을까지 시계를 한 시간 앞당기는 서머타임을 쓰기 때문이에요. 미국 동부 시간으로는 늘 오전 8시 30분에 나오지만, 서머타임 기간에는 한국 시간으로 한 시간 이른 밤 9시 30분이 돼요.' },
      { question: '1월에 나오는 CPI는 몇 월 물가인가요?', answer: '바로 앞달, 12월 물가예요. 한 달 동안 모은 가격을 정리해 다음 달 중순쯤 발표해요.' },
      { question: 'CPI와 PCE는 무엇이 다른가요?', answer: 'CPI는 가계가 직접 낸 돈을 기준으로 재고, PCE는 회사나 정부가 대신 내 준 의료비처럼 가계를 위해 쓴 돈까지 넣어요. 물건마다 매기는 비중도 달라서 두 숫자가 조금씩 어긋나요. 미국 중앙은행인 연준이 말하는 물가 목표 2%는 PCE가 기준이에요.' },
      { question: 'CPI가 높게 나오면 주가가 내려가나요?', answer: '꼭 그렇지는 않아요. 물가가 높으면 금리가 오래 높게 머물 수 있다는 걱정이 커질 수 있어요. 하지만 시장이 이미 예상한 숫자였다면 반응이 작을 수도 있고, 회사마다 받는 영향도 달라요.' },
    ],
    ask: '미국 CPI가 높게 나오면 왜 주식시장이 흔들릴 수 있어요?',
    sources: [
      { label: '미국 노동통계국 · CPI 발표 일정', url: 'https://www.bls.gov/schedule/news_release/cpi.htm' },
      { label: '미국 노동통계국 · CPI 묻고 답하기', url: 'https://www.bls.gov/cpi/questions-and-answers.htm' },
      { label: 'FRED · 소비자물가지수(CPIAUCNS)', url: 'https://fred.stlouisfed.org/series/CPIAUCNS' },
    ],
  },
  fomc: {
    name: 'FOMC 금리 결정',
    heading: 'FOMC 일정',
    metaTitle: 'FOMC 일정 — 금리 발표 한국시간과 점도표',
    metaDescription: (year, days, count) => `${year}년 FOMC 금리 발표 ${count}번을 한국시간으로 모았어요. ${days} 새벽에 나와요. 점도표가 함께 나오는 회의와 지난 결정도 볼 수 있어요.`,
    lead: 'FOMC는 미국 중앙은행인 연준이 기준금리를 정하는 회의예요. 1년에 여덟 번 열리고, 결과는 한국 시간으로 새벽에 나와요.',
    blurb: '미국 중앙은행이 기준금리를 정하는 날',
    why: '미국 기준금리는 회사가 돈을 빌리는 비용과 주식의 값을 매기는 기준에 영향을 줘요. 달러의 값도 함께 움직일 수 있어, 한국 주식과 원·달러 환율을 볼 때도 살펴보는 날이에요.',
    flowTitle: '금리 결정이 내 주식까지 어떻게 이어질까요?',
    flows: [
      { title: '금리를 올리면', story: RATE_STORIES.up },
      { title: '금리를 내리면', story: RATE_STORIES.down },
      { title: '그대로 두면', story: RATE_STORIES.hold },
    ],
    watch: [
      { title: '결정문', body: '금리를 올렸는지, 내렸는지, 그대로 뒀는지와 그 이유를 짧게 적은 글이에요. 지난번 글에서 바뀐 표현이 무엇인지도 함께 봐요.' },
      { title: '점도표', body: '회의에 참석한 위원들이 앞으로의 금리를 예상해 점으로 찍은 표예요. 1년에 네 번, 경제 전망과 함께 나와요. 약속이 아니라 그때의 예상이라 다음 점도표에서 바뀔 수 있어요.' },
      { title: '의장 기자회견', body: '결정문이 나온 뒤 연준 의장이 질문에 답해요. 물가와 고용을 어떻게 보고 있는지, 다음에 무엇을 살펴볼지 설명하는 자리예요.' },
    ],
    mine: '금리는 회사가 돈을 빌리는 비용과 주식을 평가하는 기준에 함께 영향을 줘요. 빚이 많은 회사와 현금이 많은 회사가 받는 영향이 다르고, 미국 주식이라면 원화로 바꾼 가치에 환율도 함께 움직여요.',
    trendTitle: '최근 회의마다 정한 미국 기준금리',
    trendNote: '연준은 기준금리를 한 숫자가 아니라 범위로 정해요. 그림은 그 범위의 위쪽 금리로 그렸어요.',
    resultHead: '정한 금리',
    subjectHead: '회의 날짜(미국)',
    faqs: [
      { question: '회의 날짜와 한국 발표 날짜가 왜 다른가요?', answer: '회의는 미국에서 이틀 동안 열리고, 둘째 날 오후 2시(미국 동부 시간)에 결과가 나와요. 그때 한국은 이미 다음 날 새벽이에요.' },
      { question: '왜 새벽 3시일 때와 4시일 때가 있나요?', answer: '미국이 서머타임을 쓰는 3월 둘째 일요일부터 11월 첫째 일요일까지는 새벽 3시, 그 밖에는 새벽 4시예요.' },
      { question: '의사록은 언제 나오나요?', answer: '금리를 결정한 날부터 3주 뒤에 나와요. 위원들이 어떤 이유로 의견을 냈는지 결정문보다 자세히 적혀 있어요.' },
      { question: '일정이 바뀔 수도 있나요?', answer: '연준은 각 회의 날짜를 바로 앞 회의에서 확정하기 전까지 예정으로 둬요. 이 표는 연준의 공식 일정을 읽어 와서, 날짜가 바뀌면 함께 바뀌어요.' },
    ],
    ask: 'FOMC에서 금리를 그대로 뒀는데도 왜 주가가 움직일 수 있어요?',
    sources: [
      { label: '연준 · FOMC 회의 일정과 결정문', url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' },
      { label: 'FRED · 미국 기준금리 목표 범위', url: 'https://fred.stlouisfed.org/series/DFEDTARU' },
    ],
  },
  'us-jobs': {
    name: '미국 고용보고서',
    heading: '미국 고용보고서 발표일',
    metaTitle: '미국 고용보고서 발표일 — 비농업 고용·실업률 한국시간',
    metaDescription: (year, days, count) => `${year}년 미국 고용보고서(비농업 고용·실업률) 발표일 ${count}번을 한국시간으로 모았어요. ${days}. 겨울에는 밤 10시 30분, 서머타임에는 밤 9시 30분에 나와요.`,
    lead: '미국에서 일자리가 얼마나 늘었고 실업률이 몇 퍼센트인지 알려주는 보고서예요. 미국 노동통계국이 매달 한 번 발표해요.',
    blurb: '미국 일자리와 실업률이 어떻게 변했는지',
    why: '미국 경제에서 가장 큰 몫은 사람들이 쓰는 돈이에요. 일자리와 임금은 그 돈이 어디에서 나오는지 보여줘요. 연준도 물가와 함께 고용을 살피며 금리를 정해요.',
    flowTitle: '일자리가 달라지면 어떤 일이 이어질까요?',
    flows: [{ story: ECON_EDUCATION.jobs.story }],
    watch: [
      { title: '비농업 고용', body: '농사, 자영업, 가정에 고용된 일을 뺀 일자리 수예요. 뉴스에서 ‘일자리가 몇만 개 늘었다’고 할 때 보통 이 숫자를 말해요.' },
      { title: '실업률', body: '일하고 있거나 일자리를 찾는 사람 가운데 아직 일자리가 없는 사람의 비율이에요. 일자리 찾기를 그만둔 사람은 세지 않아요.' },
      { title: '시간당 임금', body: '임금이 오르면 쓸 돈이 늘어 소비에 도움이 될 수 있고, 회사에는 비용이 돼 물가 걱정으로 이어지기도 해요.' },
    ],
    mine: '일자리가 늘면 물건이 더 팔릴 거라는 기대와, 금리가 늦게 내려갈 수 있다는 걱정이 함께 생길 수 있어요. 가진 회사가 손님의 지갑에 기대는 곳인지, 이자 부담이 큰 곳인지에 따라 읽는 방법이 달라져요.',
    trendTitle: '최근 1년 동안의 미국 실업률',
    trendNote: '계절 영향을 고친 공식 실업률이에요. 나중에 고쳐진 숫자가 들어 있을 수 있어요.',
    resultHead: '결과',
    subjectHead: '어느 달 고용',
    faqs: [
      { question: '비농업 고용은 무엇을 빼고 센 숫자인가요?', answer: '농사짓는 사람, 자영업자, 돈을 받지 않고 가족 일을 돕는 사람, 가정에 고용된 사람을 뺀 회사와 기관의 일자리 수예요.' },
      { question: '지난달 숫자가 나중에 바뀌기도 하나요?', answer: '네. 회사와 기관이 늦게 낸 자료를 더해, 앞선 두 달의 일자리 수를 다음 발표에서 함께 고쳐요. 그래서 새 숫자와 함께 고쳐진 숫자도 살펴봐요.' },
      { question: '일자리가 늘면 주가에 좋은 소식인가요?', answer: '한쪽으로만 읽기는 어려워요. 소비와 기업 매출에는 도움이 될 수 있지만, 물가 걱정이 남아 금리가 늦게 내려갈 수 있다는 뜻으로 읽히기도 해요.' },
      { question: '왜 밤 9시 30분일 때와 10시 30분일 때가 있나요?', answer: '미국 동부 시간으로는 늘 오전 8시 30분에 나와요. 미국이 서머타임을 쓰는 기간에는 한국 시간으로 한 시간 이른 밤 9시 30분이 돼요.' },
    ],
    ask: '미국 일자리가 늘었는데 왜 주식시장이 싫어할 때도 있어요?',
    sources: [
      { label: '미국 노동통계국 · 고용보고서 발표 일정', url: 'https://www.bls.gov/schedule/news_release/empsit.htm' },
      { label: '미국 노동통계국 · 고용보고서 조사 방법', url: 'https://www.bls.gov/news.release/empsit.tn.htm' },
      { label: 'FRED · 실업률(UNRATE)', url: 'https://fred.stlouisfed.org/series/UNRATE' },
      { label: 'FRED · 비농업 고용(PAYEMS)', url: 'https://fred.stlouisfed.org/series/PAYEMS' },
    ],
  },
  'us-pce': {
    name: '미국 PCE 물가',
    heading: '미국 PCE 물가 발표일',
    metaTitle: '미국 PCE 물가 발표일 — 한국시간 일정과 결과',
    metaDescription: (year, days, count) => `${year}년 미국 개인소비지출(PCE) 물가지수 발표일 ${count}번을 한국시간으로 모았어요. ${days}. 연준이 물가 목표 2%를 말할 때 보는 숫자예요.`,
    lead: '개인소비지출(PCE) 물가지수는 미국 사람들이 쓴 돈을 바탕으로 물가가 얼마나 올랐는지 재는 숫자예요. 연준이 물가 목표 2%를 말할 때 이 숫자를 봐요.',
    blurb: '연준이 물가 목표를 말할 때 보는 숫자',
    why: '연준은 물가가 1년에 2%쯤 오르는 상태를 목표로 삼아요. 이 숫자가 목표에서 얼마나 떨어져 있는지에 따라, 금리를 내릴지 더 기다릴지에 대한 시장의 생각이 달라져요.',
    flowTitle: '이 숫자가 금리와 회사까지 어떻게 이어질까요?',
    flows: [{ story: ECON_EDUCATION.pce.story }],
    watch: [
      { title: '근원 PCE', body: '값이 자주 크게 움직이는 식품과 에너지를 뺀 숫자예요. 물가의 큰 흐름을 볼 때 전체 숫자와 함께 봐요.' },
      { title: 'CPI와 나란히 보기', body: '같은 달의 물가라도 CPI가 2주쯤 먼저 나와요. 두 숫자가 같은 방향인지, 벌어졌다면 얼마나 다른지 살펴봐요.' },
      { title: '소득과 소비', body: '같은 자료에 미국 사람들이 번 돈과 쓴 돈도 함께 나와요. 물가가 올라도 지갑을 계속 여는지 볼 수 있어요.' },
    ],
    mine: '연준의 금리 판단과 가까운 숫자라, 돈을 빌려 사업을 키우는 회사나 먼 훗날의 이익을 기대하는 회사는 이 숫자가 바꾸는 금리 전망에 더 민감할 수 있어요.',
    trendTitle: '최근 1년 동안의 PCE 물가 상승률',
    trendNote: '1년 전 같은 달과 비교한 비율이에요. 나중에 고쳐진 숫자가 들어 있을 수 있어요.',
    resultHead: '1년 전보다',
    subjectHead: '어느 달 물가',
    faqs: [
      { question: 'CPI가 있는데 왜 PCE도 보나요?', answer: '연준이 물가 목표 2%를 PCE 물가지수로 정해 두었기 때문이에요. CPI는 가계가 직접 낸 돈을 재고, PCE는 회사나 정부가 가계를 위해 대신 쓴 돈까지 넣어요.' },
      { question: 'PCE는 왜 CPI보다 늦게 나오나요?', answer: '미국 경제분석국이 소득과 소비 자료를 함께 정리해서 내기 때문이에요. 보통 다음 달 말쯤 나와요.' },
      { question: '한국 시간으로 몇 시에 나오나요?', answer: '미국 동부 시간 오전 8시 30분이에요. 한국 시간으로는 겨울에 밤 10시 30분, 미국이 서머타임을 쓰는 기간에는 밤 9시 30분이에요.' },
    ],
    ask: 'PCE 물가와 CPI는 왜 둘 다 봐야 해요?',
    sources: [
      { label: '미국 경제분석국 · 발표 일정', url: 'https://www.bea.gov/news/schedule' },
      { label: '미국 경제분석국 · PCE와 CPI의 차이', url: 'https://www.bea.gov/help/faq/555' },
      { label: '연준 · 물가 목표 2%', url: 'https://www.federalreserve.gov/faqs/economy_14400.htm' },
      { label: 'FRED · PCE 물가지수(PCEPI)', url: 'https://fred.stlouisfed.org/series/PCEPI' },
    ],
  },
  bok: {
    name: '한국은행 기준금리',
    heading: '한국은행 기준금리 결정일',
    metaTitle: '금통위 일정 — 한국은행 기준금리 결정일과 결과',
    metaDescription: (year, days, count) => `${year}년 한국은행 금융통화위원회(금통위)의 기준금리 결정일 ${count}번을 모았어요. ${days}. 지금 기준금리와 지난 결정도 함께 볼 수 있어요.`,
    lead: '한국은행 금융통화위원회(금통위)가 우리나라 기준금리를 정하는 날이에요. 1년에 여덟 번 열리고, 보통 그날 오전에 결과가 나와요.',
    blurb: '우리나라 기준금리를 정하는 날',
    why: '한국 기준금리는 국내 회사가 돈을 빌리는 비용과 가계의 이자 부담에 영향을 줘요. 사람들이 쓸 수 있는 돈과 원화의 값도 함께 달라질 수 있어요.',
    flowTitle: '기준금리가 바뀌면 어떤 일이 이어질까요?',
    flows: [{ story: ECON_EDUCATION.bok.story }],
    watch: [
      { title: '결정문', body: '기준금리를 얼마로 정했는지와 물가·경기를 어떻게 보고 있는지 적은 글이에요. 한국은행 누리집에 그날 올라와요.' },
      { title: '미국 금리와의 차이', body: '두 나라의 금리 차이가 벌어지거나 줄면 돈의 흐름과 원·달러 환율에 영향을 줄 수 있어요.' },
      { title: '내 대출의 금리 종류', body: '고정금리 대출은 약속한 기간 동안 이자가 바로 바뀌지 않아요. 변동금리 대출은 정해진 주기가 돌아올 때 새 금리가 반영돼요.' },
    ],
    mine: '금융회사, 건설사, 빚이 많은 회사처럼 업종에 따라 받는 영향이 달라요. 금리 결정과 함께 가진 회사의 빚과 이자 부담을 살펴보면 연결을 이해하기 쉬워요.',
    trendTitle: '최근 결정마다 정한 한국 기준금리',
    trendNote: '한국은행이 공개한 기준금리 변경 기록으로 그렸어요.',
    resultHead: '정한 금리',
    faqs: [
      { question: '금통위는 1년에 몇 번 금리를 정하나요?', answer: '여덟 번이에요. 그 밖에 3월, 6월, 9월, 12월에는 금융시장이 안정적인지 살피는 회의가 따로 열려요. 이 회의에서는 기준금리를 정하지 않아요.' },
      { question: '결과는 몇 시에 나오나요?', answer: '한국은행 일정표에는 날짜만 있고 시각은 적혀 있지 않아요. 보통 그날 오전에 결과가 나와요.' },
      { question: '기준금리가 오르면 예금과 대출 금리도 바로 오르나요?', answer: '은행 금리에도 영향을 주지만 같은 날, 같은 만큼 바뀌는 것은 아니에요. 예금과 대출은 상품과 금리가 바뀌는 주기에 따라 반영되는 때가 달라요.' },
    ],
    ask: '한국은행이 기준금리를 바꾸면 국내 주식에는 어떤 영향이 있어요?',
    sources: [
      { label: '한국은행 · 통화정책방향 결정회의 일정', url: 'https://www.bok.or.kr/portal/singl/crncyPolicyDrcMtg/listYear.do?menuNo=200755&mtgSe=A' },
      { label: '한국은행 · 기준금리 추이', url: 'https://www.bok.or.kr/portal/singl/baseRate/list.do?dataSeCd=01&menuNo=200643' },
    ],
  },
};

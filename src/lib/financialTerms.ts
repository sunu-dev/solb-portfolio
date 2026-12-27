import { STOCK_LESSONS } from '@/config/stockLearning';
import { LEARNING_TERMS } from '@/config/stockLearningGraph';
import { FUNDS } from './fundExploration';
import { benchmarkLesson, FUND_FOUNDATIONS } from './fundLearning';
import { CIRCUIT_RULE_URL, SIDECAR_RULE_URL } from '@/config/marketWatch';

export interface FinancialTerm {
  id:string; title:string; aliases:readonly string[]; meaning:string; example?:string;
  source:string; related?:readonly string[];
}
const etfSource='https://www.investor.gov/introduction-investing/investing-basics/glossary/exchange-traded-fund-etf';
const indexSource='https://www.investor.gov/introduction-investing/investing-basics/glossary/index-fund';
const dailySource='https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-alerts/sec';
const stocksSource='https://www.investor.gov/introduction-investing/investing-basics/investment-products/stocks';
const bondsSource='https://www.investor.gov/introduction-investing/investing-basics/investment-products/bonds-or-fixed-income-products/bonds';
const statementsSource='https://www.sec.gov/about/reports-publications/beginners-guide-financial-statements';
const technicalSource='https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/';
const INVESTOR_GLOSSARY='https://www.investor.gov/introduction-investing/investing-basics/glossary';
const LAW_BW='https://www.law.go.kr/법령/상법/제516조의2';
const LAW_CB='https://www.law.go.kr/법령/상법/제513조';
const LAW_NEW_SHARES='https://www.law.go.kr/법령/상법/제416조';
const LAW_BONUS_ISSUE='https://www.law.go.kr/법령/상법/제461조';
const LAW_BUYBACK='https://www.law.go.kr/법령/상법/제341조의4';
const LAW_SHORT_SALE='https://www.law.go.kr/법령/자본시장과금융투자업에관한법률/제180조';
const RULE_REFIXING='https://www.law.go.kr/행정규칙/증권의발행및공시등에관한규정/제5-23조';
const DART_URL='https://dart.fss.or.kr/';
const KRX_URL='https://www.krx.co.kr/';
const KRX_FAIR_DISCLOSURE='https://regulation.krx.co.kr/contents/RGL/02/02010203/RGL02010203.jsp';
const KCMI_ANALYSTS='https://www.kcmi.re.kr/report/report_view?report_no=2266';
const LAW_SECURITIES='https://www.law.go.kr/법령/자본시장과금융투자업에관한법률/제4조';
const LAW_CLASS_SHARES='https://www.law.go.kr/법령/상법/제344조';
// A chapter about a concept is not necessarily a definition of every word in it.
const CONCEPT_DEFINITIONS:Record<string,string>={
  '영업활동 현금흐름':'회사가 주된 사업을 하면서 실제로 받은 돈과 지출한 돈의 차이예요. 장부에 기록한 이익과 실제로 들어온 돈은 다를 수 있어요.',
  '현금흐름표':'일정 기간 실제로 들어오고 나간 돈을 영업·투자·자금 조달 활동으로 나누어 보여주는 자료예요. 이익이 난 회사가 현금도 충분한지 살펴볼 때 함께 봐요.',
  '현금 흐름':'일정 기간 실제로 들어오고 나간 돈의 움직임이에요. 물건을 팔았어도 돈을 나중에 받기로 했다면, 매출을 기록한 때와 현금이 들어온 때가 다를 수 있어요.',
  '순이익':'판매 수입에서 관련 비용과 세금 등을 반영하고 남은 이익이에요. 매출이 늘어도 비용이 더 많이 늘면 순이익은 줄 수 있어요.',
  'PER':'주가를 한 주당 이익으로 나눈 숫자예요. 회사가 버는 이익에 비해 주가가 어느 정도인지 보는 기준이며, 낮다는 이유만으로 좋은 투자가 되지는 않아요.',
  '가이던스':'회사가 앞으로의 매출·이익·사업 상황 등을 어떻게 예상하는지 밝힌 전망이에요. 이미 발표한 실제 실적이나 외부 전문가의 예상과는 구분해요.',
  '수주잔고':'이미 받은 주문 중 아직 매출로 이어지지 않은 물량이나 금액이에요. 주문을 실제로 공급하고 대금을 받는 시점, 계약 조건도 함께 확인해요.',
  '이익률':'매출에서 이익이 차지하는 비율이에요. 영업이익을 기준으로 하는지, 순이익을 기준으로 하는지에 따라 다른 숫자가 돼요.',
  '설비 투자':'회사가 공장·장비처럼 오래 사용할 자산에 돈을 쓰는 일이에요. 지금 현금이 나가더라도 실제 생산과 판매로 이어지는 데 시간이 걸릴 수 있어요.',
  '원자재':'제품을 만드는 데 쓰는 기본 재료예요. 석유·금속·목재 등이 있고, 어떤 재료를 쓰는지에 따라 가격 변화가 회사의 비용에 미치는 영향도 달라요.',
  '배당수익률':'일정 기간의 주당 배당금을 주가로 나눈 비율이에요. 과거에 지급한 금액인지 앞으로의 예상인지 확인해야 하며, 가격 손실까지 반영한 전체 수익률은 아니에요.',
  '배당':'회사가 번 이익 등을 주주에게 나눠주는 것이에요. 지급 여부와 금액은 바뀔 수 있고, 배당을 받아도 주가가 더 크게 내리면 전체로는 손실일 수 있어요.',
  '희석':'주식 수가 늘어나면서 기존 주주의 소유 비율 등이 작아지는 일이에요. 새로 들어온 자금과 발행 조건도 함께 봐야 하며, 주가가 반드시 내린다는 뜻은 아니에요.',
  '차입금':'회사가 다른 곳에서 빌린 돈이에요. 언제 갚아야 하는지, 이자를 얼마나 내는지, 갚을 현금이 충분한지를 함께 확인해요.',
  '물가':'여러 상품과 서비스의 가격 수준을 함께 보는 말이에요. 한 물건의 가격 변화와 전체 물가의 변화는 다를 수 있어요.',
  '분산':'여러 기업이나 자산에 나누어 투자하는 방식이에요. 특정 한 곳의 손실이 전체에 미치는 영향을 줄이려는 것이며, 전체 손실을 없애는 보장은 아니에요.',
  // 단어 단위 연결(2026-12-02) 뒤 끊긴 합성어 중, 그 자체로 뜻이 분명하고 저장소에 근거가 있는 말만 따로 둔다.
  '분산투자':'여러 기업이나 자산에 나누어 투자하는 방식이에요. 특정 한 곳의 손실이 전체에 미치는 영향을 줄이려는 것이며, 전체 손실을 없애는 보장은 아니에요.',
  '소비자물가':'가계가 사는 여러 상품과 서비스의 가격 수준이에요. 나라마다 소비자물가지수로 발표하며, 한 물건의 가격 변화와 전체 소비자물가의 변화는 다를 수 있어요.',
  '기준금리':'중앙은행이 정책으로 정하는 금리예요. 시중의 대출·예금 금리에 영향을 주는 출발점이에요.',
  '정책금리':'중앙은행이 정책으로 정하는 금리로, 기준금리라고도 해요. 시중의 대출·예금 금리에 영향을 주는 출발점이에요.',
};
export const FINANCIAL_TERMS:FinancialTerm[]=[
  {id:'stock',title:'주식 · 회사의 일부를 소유하는 권리',aliases:['주식'],meaning:'회사의 일부를 소유하는 권리를 나눈 것이에요. 회사에 대한 기대와 시장 상황 등에 따라 사고파는 가격이 바뀌며, 투자한 돈을 잃을 수도 있어요.',source:stocksSource,related:['stock-price','revenue']},
  {id:'stock-price',title:'주가 · 주식 한 주를 사고파는 가격',aliases:['주가'],meaning:'회사 주식 한 주가 시장에서 거래되는 가격이에요. 한 주의 가격이 높다는 것과 회사 전체의 가치가 크다는 것은 다른 이야기예요.',source:stocksSource,related:['stock','weight']},
  {id:'bond',title:'채권 · 돈을 빌려주고 돌려받기로 한 권리',aliases:['채권'],meaning:'국가나 회사 등에 돈을 빌려주고 정해진 조건에 따라 이자와 원금을 돌려받기로 한 권리예요. 약속을 지키지 못할 위험이 있고, 중간에 사고파는 가격도 달라질 수 있어요.',source:bondsSource,related:['asset:treasury','asset:corporate-bond']},
  {id:'interest',title:'금리 · 돈을 빌리거나 맡기는 대가의 비율',aliases:['금리'],meaning:'돈을 빌리거나 맡겼을 때 내거나 받는 이자를 비율로 나타낸 것이에요. 기간과 상품 조건에 따라 실제 금액은 달라져요.',example:'가상으로 100만원에 연 5%의 단순 이자를 적용하면 1년 이자는 5만원이에요. 세금과 다른 비용은 제외한 예시예요.',source:bondsSource,related:['bond','return']},
  {id:'revenue',title:'매출 · 제품과 서비스를 팔아 올린 금액',aliases:['매출'],meaning:'제품과 서비스를 판매해 올린 금액이에요. 재료비·인건비·세금 등을 빼고 남은 돈과는 구분해요.',source:statementsSource,related:['concept:순이익','concept:이익률']},
  {id:'etf',title:'ETF · 주식처럼 사고파는 투자 상품',aliases:['ETF','상장지수펀드'],meaning:'여러 투자자가 모은 돈을 정해진 자산이나 투자 방식에 맞춰 운용하고, 그 몫을 주식처럼 거래소에서 사고팔 수 있게 만든 상품이에요. 무엇에 투자하고 어떻게 운용하는지는 상품마다 달라요.',example:'반도체 ETF와 금 ETF는 모두 주식처럼 거래하지만, 가격에 영향을 주는 투자 대상은 달라요.',source:etfSource,related:['fund','index','leverage']},
  {id:'fund',title:'펀드 · 모은 돈을 정해진 방식으로 운용하는 상품',aliases:['펀드'],meaning:'여러 투자자의 돈을 모아 정해진 대상과 방식에 따라 운용하는 투자 상품이에요. 운용 결과에 따라 투자한 돈이 늘거나 줄 수 있어요.',source:etfSource,related:['etf']},
  {
    id: 'stock-market-stabilization-fund',
    title: '증안펀드 · 증권시장안정펀드',
    aliases: ['증안펀드', '증권시장안정펀드', '증권시장 안정펀드', '증시안정펀드', '증시 안정펀드'],
    meaning: '증권시장안정펀드는 주식시장이 크게 흔들릴 때 시장을 안정시키기 위해 금융회사와 증권 유관기관이 함께 마련하는 자금이에요. 필요하면 여러 회사의 주식을 한데 묶은 지수 상품을 사들여 시장에 매수 수요를 보태요.',
    example: '금융회사들이 돈을 내기로 약속한 날과 펀드가 실제로 지수 상품을 산 날은 다를 수 있어요. 뉴스를 볼 때 어느 단계인지 확인해 보세요.',
    source: 'https://www.fsc.go.kr/po010101/74223',
    related: ['fund', 'index'],
  },
  {id:'distribution',title:'분배금 · 투자 상품이 보유자에게 나눠주는 돈',aliases:['분배금'],meaning:'ETF 같은 투자 상품이 운용 과정에서 생긴 수입 등을 보유자에게 나눠주는 돈이에요. 지급액만 보고 이익을 판단하지 않고, 상품의 가격 변화와 함께 봐야 해요.',example:'가상으로 분배금 1천원을 받아도 상품 가격이 그보다 크게 내렸다면, 전체로는 손실일 수 있어요.',source:etfSource,related:['etf','return']},
  {id:'stock-split',title:'주식분할 · 한 주를 여러 주로 나누기',aliases:['주식분할','주식 분할','액면분할'],meaning:'한 주를 여러 주로 나누어 주식 수와 한 주의 가격을 조정하는 일이에요. 나누는 행위 자체로 내가 가진 전체 가치가 늘어나지는 않아요.',example:'가상으로 10만원짜리 한 주를 2대1로 나누면 5만원짜리 두 주가 되는 식이에요. 다른 가격 변화는 없다고 가정한 예시예요.',source:'https://www.investor.gov/introduction-investing/investing-basics/glossary/stock-split',related:['stock-price','stock']},
  {id:'reverse-split',title:'주식병합 · 여러 주를 한 주로 합치기',aliases:['주식병합','주식 병합'],meaning:'여러 주를 한 주로 합쳐 주식 수와 한 주의 가격을 조정하는 일이에요. 한 주의 가격이 높아져도 그 조정만으로 전체 투자 가치가 늘어나는 것은 아니에요.',source:'https://www.investor.gov/introduction-investing/investing-basics/glossary/reverse-stock-splits',related:['stock-split','stock-price']},
  {id:'adjusted-price',title:'수정주가 · 배당·분할 등을 반영해 보정한 가격',aliases:['수정주가'],meaning:'배당이나 주식분할 같은 변화 이후에도 과거와 비교할 수 있게 보정한 가격이에요. 어떤 항목을 반영했는지는 자료마다 다를 수 있어요. 차트의 계산 기준을 함께 확인해야 해요.',source:'https://help.yahoo.com/kb/SLN28256.html',related:['stock-split','distribution']},
  {id:'weight',title:'비중 · 전체에서 차지하는 비율',aliases:['비중'],meaning:'전체 금액이나 계산에서 특정 자산이 차지하는 비율이에요. 주가를 묶어 계산하는 지수에서는 기업마다 반영하는 비율이 다를 수 있어요.',example:'가상으로 총 100만원 중 한 종목에 20만원을 투자했다면, 그 종목의 비중은 20%예요.',source:indexSource,related:['index']},
  {id:'return',title:'수익률 · 투자한 금액에 비해 늘거나 줄어든 비율',aliases:['수익률'],meaning:'처음 투자한 금액과 비교해 돈이 얼마나 늘거나 줄었는지 나타내는 비율이에요. 비용과 세금, 받은 현금을 포함하는 기준에 따라 계산 결과가 달라질 수 있어요.',example:'가상으로 1만원이 1만1천원이 되면 +10%, 9천원이 되면 −10%예요. 비용과 세금은 제외한 예시예요.',source:'https://syndication.finra.org/content/key-concepts-return-and-rate-return',related:['etf','weight']},
  {id:'fx',title:'환율 · 서로 다른 돈을 바꾸는 비율',aliases:['환율'],meaning:'서로 다른 나라의 돈을 바꾸는 비율이에요. 달러당 원화 환율이 1,300원이면 1달러를 원화 1,300원으로 계산한다는 뜻이에요. 원화로 본 투자 가치는 상품 가격과 환율에 따라 달라져요.',example:'가상의 달러 상품 가격이 그대로인데 1달러가 1,300원에서 1,200원이 되면, 원화로 환산한 가치는 줄어요. 매매·환전 비용과 세금은 제외한 예시예요.',source:'https://www.investor.gov/introduction-investing/investing-basics/investment-products/international-investing',related:['return','etf']},
  {id:'benchmark',title:'기초지수 · 상품이 따라가려는 기준',aliases:['기초지수','기초 지수'],meaning:'상품이 수익률의 기준으로 삼는 가격 움직임을 뜻해요. 어떤 기업이나 자산을 넣고, 각각 얼마나 반영할지 정한 규칙으로 계산해요.',example:'SOXL은 반도체 기업들의 주가를 묶은 기준을 봐요. 엔비디아 한 회사의 주가와는 움직임이 다를 수 있어요.',source:'https://www.direxion.com/product/daily-semiconductor-bull-bear-3x-etfs',related:['index','nyse-semiconductor','etf']},
  {id:'underlying-stock',title:'기초주식 · 상품이 기준으로 삼는 회사의 주식',aliases:['기초주식'],meaning:'상품이 수익률을 따라가려는 회사의 주식이에요. 예를 들어 테슬라 주가를 기준으로 하는 상품은 테슬라 주식의 가격 움직임에서 출발해요. 여러 기업을 묶은 지수와는 구분해요.',source:'https://www.direxion.com/product/daily-tsla-bull-and-bear-leveraged-single-stock-etfs',related:['benchmark','leverage']},
  {id:'index',title:'지수 · 여러 가격의 움직임을 묶은 숫자',aliases:['주가지수','지수'],meaning:'정해진 기업이나 자산의 가격 움직임을 하나의 숫자로 묶은 기준이에요. 어떤 대상을 넣고 얼마나 반영하는지에 따라 지수의 움직임도 달라져요.',example:'가상의 지수가 100에서 101이 되면 1% 오른 것이에요. 모든 기업이 똑같이 1% 올랐다는 뜻은 아니에요.',source:indexSource,related:['benchmark','etf']},
  {id:'nyse-semiconductor',title:'NYSE 반도체지수',aliases:['NYSE 반도체지수','NYSE 반도체 지수','NYSE Semiconductor Index'],meaning:'미국 주식시장에서 거래되는 반도체 관련 기업 30곳의 주가 움직임을 하나로 묶은 기준이에요. 반도체를 설계·생산하거나 관련 장비를 만드는 기업 등이 포함돼요. 기업마다 가격 변화가 반영되는 비중은 달라요.',example:'SOXL은 이 지수의 하루 수익률 3배를 목표로 해요. 반도체 산업 전체 기업 목록과 이 지수의 구성 목록은 구분해야 해요.',source:'https://www.direxion.com/product/daily-semiconductor-bull-bear-3x-etfs',related:['nyse','index','etf']},
  {id:'nyse',title:'NYSE · 뉴욕증권거래소',aliases:['NYSE'],meaning:'미국의 주식 거래소인 뉴욕증권거래소의 영어 약자예요. 거래소는 주식 같은 증권을 사고파는 시장이에요. NYSE 반도체지수는 이 이름이 붙은 특정 지수이며, 거래소 전체 주식의 움직임을 뜻하지 않아요.',source:'https://www.nyse.com/markets/nyse',related:['nyse-semiconductor','index']},
  {id:'leverage',title:'레버리지 · 가격 변화를 배수로 확대하는 방식',aliases:['레버리지'],meaning:'기준이 되는 가격 움직임을 정해진 배수로 확대하려는 방식이에요. 주비에 설명한 일일 레버리지 상품은 하루를 기준으로 목표를 다시 맞추므로 여러 날의 수익률은 단순 배수와 달라질 수 있어요.',source:dailySource,related:['benchmark','inverse','etf']},
  {id:'inverse',title:'인버스 · 기준과 반대 방향을 목표로 하는 방식',aliases:['인버스'],meaning:'기준 가격이 내려갈 때 이익, 올라갈 때 손실이 나는 방향을 목표로 하는 방식이에요. 일일 목표 상품은 여러 날의 누적 결과가 단순히 반대가 되지는 않아요.',source:dailySource,related:['leverage','benchmark']},
  // Same rule text and official source as the market-watch sidecar notice (marketWatchAnalysis.ts), in plainer words.
  {id:'sidecar',title:'사이드카 · 프로그램 대량 주문을 5분 멈추는 장치',aliases:['사이드카'],
    meaning:'주식시장과 연결된 선물시장(정해진 미래 시점의 거래를 약속하는 시장)의 가격이 크게 움직일 때, 컴퓨터 프로그램으로 한꺼번에 내는 주문의 효력을 5분 동안 멈추는 장치예요. 개인이 내는 일반 주식 주문은 계속할 수 있어요.',
    example:'시장 전체의 거래를 멈추는 서킷브레이커와는 달라요. 사이드카가 발동됐다는 사실만으로 주가가 어느 방향으로 갈지는 알 수 없어요.',
    source:SIDECAR_RULE_URL,related:['index','stock']},
  {id:'stop-loss',title:'손절 · 손실이 더 커지지 않게 파는 것',aliases:['손절','손절가','손절매'],
    meaning:'주가가 내려 손실이 난 상태에서, 손실이 더 커지지 않게 미리 정한 가격이나 비율에서 파는 것을 말해요. 정한 가격에 닿으면 팔리도록 주문해 두는 방법도 있지만, 가격이 빠르게 움직이면 정한 가격과 다른 가격에 거래될 수 있어요.',
    example:'가상으로 10만원에 산 주식의 손절가를 9만원으로 적어 두면, 가격이 9만원에 닿았을 때 주비가 알려줘요. 주비가 대신 팔지는 않고, 팔지 말지는 직접 정해요.',
    source:'https://www.investor.gov/introduction-investing/investing-basics/glossary/stop-order',related:['stock-price','return']},
  ...[...new Map(FUNDS.flatMap(fund=>{const lesson=benchmarkLesson(fund);return lesson?[[lesson.name,lesson] as const]:[];})).values()]
    .filter(lesson=>lesson.name!=='NYSE 반도체지수')
    .map(lesson=>({id:`benchmark:${lesson.name}`,title:lesson.name,aliases:[lesson.name],meaning:lesson.meaning,example:lesson.detail,source:lesson.source,related:['index','etf']})),
  ...([
    ['treasury',['국채']],['corporate-bond',['회사채']],['real-estate',['리츠']],
    ['clo',['CLO']],['mortgage-bond',['주택저당증권','MBS']],
    ['commodity-futures',['선물 계약','원자재 선물','비트코인 선물']],['preferred',['우선주']],
    ['inflation-bond',['물가연동국채','TIPS']],
  ] as const).map(([kind,aliases])=>({id:`asset:${kind}`,title:aliases[0],aliases,
    meaning:FUND_FOUNDATIONS[kind].meaning,example:FUND_FOUNDATIONS[kind].watch,
    source:FUNDS.find(fund=>fund.kind===kind)!.issuerUrl,related:['etf']})),
  {id:'chart-average',title:'이동평균선 · 최근 가격을 평균 내어 이은 선',aliases:['이동평균선','이동평균'],meaning:'정해진 개수의 가격을 평균 낸 값을 차례로 이은 선이에요. 짧은 오르내림을 조금 줄여 가격 흐름을 살펴봐요.',example:'5분봉 20개 평균은 받은 5분 구간 가격 20개를 평균 낸 거예요. 20일 동안의 가격을 평균 낸 20일선과는 달라요.',source:technicalSource+'sma',related:['chart-candle','chart-bollinger']},
  {id:'chart-bollinger',title:'볼린저밴드 · 평균 주변의 가격 흔들림',aliases:['볼린저밴드','볼린저 밴드'],meaning:'가운데 평균선과 그 위아래의 두 경계선이에요. 최근 가격이 평균에서 많이 흩어져 있으면 두 경계 사이도 넓어져요. 경계에 닿았다는 사실만으로 사고팔 시점을 알려주지는 않아요.',example:'주비의 5분 차트는 받은 가격 20개의 평균을 가운데에 놓고, 그 가격들의 흔들림 크기의 2배를 위아래에 더하거나 빼서 그려요.',source:'https://www.bollingerbands.com/bollinger-band-rules',related:['chart-average','chart-rsi']},
  {id:'chart-rsi',title:'RSI · 최근 오른 폭과 내린 폭의 비교',aliases:['RSI'],meaning:'최근 가격이 오른 폭과 내린 폭을 비교해 0~100 사이 숫자로 나타낸 거예요. 70 이상이나 30 이하인지 살펴보기도 하지만, 그 값만으로 이후 방향을 알 수는 없어요.',example:'주비의 5분 차트는 14개 구간을 기준으로 계산해요. RSI가 낮은 채로 가격이 계속 내려갈 수도 있어요.',source:technicalSource+'RSI',related:['chart-average','chart-macd']},
  {id:'chart-macd',title:'MACD · 두 가격 평균 사이의 변화',aliases:['MACD'],meaning:'최근 가격에 더 비중을 둔 짧은 평균과 긴 평균의 차이예요. 그 차이가 벌어지거나 줄어드는 모습을 함께 봐요.',example:'주비는 12개·26개 구간 평균의 차이와, 그 차이의 9개 구간 평균을 비교해요. 모두 5분봉 기준이며 일봉 지표와는 달라요.',source:technicalSource+'macd',related:['chart-average','chart-rsi']},
  {id:'chart-candle',title:'5분봉 · 한 구간의 가격을 그린 모양',aliases:['5분봉','캔들'],meaning:'한 구간에서 첫 가격·마지막 가격·가장 높고 낮은 가격을 함께 그린 거예요. 몸통은 첫 가격과 마지막 가격 사이, 위아래 꼬리는 그 밖에서 거래된 가격을 보여줘요.',source:'https://www.cmegroup.com/education/courses/technical-analysis/chart-types-candlestick-line-bar.html',related:['chart-average']},
  {id:'chart-volume',title:'거래량 · 거래된 주식 수',aliases:['거래량'],meaning:'정해진 시간 동안 거래된 주식이 몇 주인지 세는 수치예요. 거래량이 많다는 사실만으로 가격이 오를지 내릴지, 누가 샀는지는 알 수 없어요.',example:'가령 5분 동안 100주, 200주, 50주가 차례로 거래됐다면 그 구간의 거래량은 350주예요. 거래한 사람 수나 거래 금액과는 달라요.',source:'https://www.cmegroup.com/education/courses/introduction-to-futures/what-is-volume.html'},
  {id:'chart-turns',title:'고점·저점 · 비교 범위의 높고 낮은 가격',aliases:['고점','저점','차트 전환점'],meaning:'고점과 저점은 어떤 범위와 비교하는지에 따라 달라요. 52주 고점은 최근 52주 동안 가장 높은 가격이에요. 차트에서 방향이 돌아선 곳을 찾을 때는 주변 가격보다 높거나 낮은 지점을 살펴봐요.',example:'이 화면은 받은 가격의 앞뒤 2개씩과 비교해 전환점을 찾아요. 마지막 가격은 뒤의 자료가 아직 없어 같은 방식으로 확정하지 않아요.',source:'https://www.fidelity.com/learning-center/trading-investing/technical-analysis/using-technical-analysis'},
  // 2026-12-08 주식비서 필수 용어 보강: 사채·증자·주문·시장 제도·공시. 출처는 SEC 투자자 안내, 국가법령정보센터, 전자공시, 한국거래소.
  {id:'warrant',title:'워런트 · 정해진 가격에 새 주식을 살 수 있는 권리',aliases:['워런트','신주인수권','신주인수권증권'],
    meaning:'정해진 기간 동안 정해진 가격(행사가격)으로 그 회사가 새로 발행하는 주식을 살 수 있는 권리예요. 권리를 쓰면(행사) 회사가 새 주식을 발행하므로 전체 주식 수가 늘어날 수 있어요.',
    example:'행사가격이 1만원일 때 주가가 1만5천원이면 권리를 쓰는 쪽이 유리하고, 주가가 8천원이면 쓰지 않을 수 있어요. 많이 행사될수록 기존 주주의 몫은 작아질 수 있어요.',
    source:LAW_BW,related:['bond-with-warrant','convertible-bond','refixing']},
  {id:'bond-with-warrant',title:'신주인수권부사채(BW) · 워런트가 붙은 채권',aliases:['신주인수권부사채','분리형 신주인수권부사채','비분리형 신주인수권부사채','분리형 BW','분리형 워런트','BW'],
    meaning:'회사가 돈을 빌리며 발행하는 채권(사채)에 워런트를 붙인 거예요. 채권으로 이자와 원금을 받으면서, 정해진 가격에 새 주식을 살 권리도 함께 가져요. 채권과 워런트를 떼어 따로 사고팔 수 있으면 분리형, 뗄 수 없으면 비분리형이에요.',
    example:'분리형이면 워런트만 따로 거래될 수 있어서, 채권을 가진 사람과 워런트를 가진 사람이 달라질 수 있어요. 한국에서는 떼어 낸 워런트가 신주인수권증권으로 상장돼 거래되기도 해요.',
    source:LAW_BW,related:['warrant','convertible-bond','bond']},
  {id:'convertible-bond',title:'전환사채(CB) · 주식으로 바꿀 수 있는 채권',aliases:['전환사채'],
    meaning:'정해진 조건에 따라 채권을 그 회사 주식으로 바꿀(전환할) 수 있는 채권이에요. 바꾸면 채권은 없어지고 새 주식이 생겨요. 신주인수권부사채는 채권을 그대로 두고 보통 돈을 더 내서 주식을 사는 권리가 붙은 것이라 서로 달라요.',
    example:'전환가격이 1만원이고 채권이 100만원어치라면 전환할 때 주식 100주를 받아요. 주식 수가 늘어나니 기존 주주의 몫은 작아질 수 있어요.',
    source:LAW_CB,related:['bond-with-warrant','refixing','bond']},
  {id:'refixing',title:'리픽싱 · 전환·행사가격을 낮추는 조정',aliases:['리픽싱','전환가액 조정','행사가액 조정','전환가격 조정'],
    meaning:'주가가 내려가면 전환사채의 전환가격이나 워런트의 행사가격을 정해진 범위 안에서 낮추는 조건이에요. 가격이 낮아지면 같은 채권으로 받을 수 있는 주식 수가 늘어나요.',
    example:'전환가격이 1만원에서 8천원으로 조정되면 100만원어치 채권으로 받는 주식은 100주에서 125주로 늘어요. 그래서 공시에서 조정 조건과 가장 낮게 내려갈 수 있는 가격을 함께 봐요.',
    source:RULE_REFIXING,related:['convertible-bond','warrant']},
  {id:'market-order',title:'시장가 주문 · 가격을 정하지 않고 바로 사고파는 주문',aliases:['시장가 주문','시장가'],
    meaning:'가격을 정하지 않고 지금 거래할 수 있는 가격에 바로 사거나 파는 주문이에요. 빨리 체결되는 대신, 거래가 적거나 가격이 빠르게 움직이면 예상과 다른 가격에 체결될 수 있어요.',
    example:'팔려는 주문이 1만원에 10주, 1만100원에 10주 있을 때 시장가로 20주를 사면 10주는 1만100원에 사게 돼요.',
    source:`${INVESTOR_GLOSSARY}/market-order`,related:['limit-order','quote']},
  {id:'limit-order',title:'지정가 주문 · 원하는 가격을 정해 두는 주문',aliases:['지정가 주문','지정가'],
    meaning:'사거나 팔 가격을 정해 두는 주문이에요. 정한 가격이나 그보다 유리한 가격에만 체결되고, 그 가격에 거래 상대가 없으면 체결되지 않을 수 있어요.',
    example:'1만원에 사겠다고 지정가로 주문했는데 주가가 1만200원 아래로 내려오지 않으면 주문은 체결되지 않고 남아 있어요.',
    source:`${INVESTOR_GLOSSARY}/limit-orders`,related:['market-order','quote']},
  {id:'quote',title:'호가 · 사고팔려고 내놓은 가격',aliases:['호가','매수호가','매도호가','호가창'],
    meaning:'사려는 사람이 부른 가격(매수호가)과 팔려는 사람이 부른 가격(매도호가)이에요. 호가창에는 가격별로 쌓인 주문 수량이 보여요. 두 가격의 차이가 크면 바로 사고팔 때 불리한 가격에 거래되기 쉬워요.',
    example:'매수호가 9,990원, 매도호가 1만원이면 지금 바로 사면 1만원, 바로 팔면 9,990원에 거래돼요.',
    source:`${INVESTOR_GLOSSARY}/bid-price`,related:['market-order','limit-order']},
  {id:'price-limit',title:'상한가·하한가 · 하루에 움직일 수 있는 가격의 끝',aliases:['상한가','하한가','가격제한폭'],
    meaning:'한국 주식시장에서 한 종목의 가격이 하루에 오르내릴 수 있는 범위의 끝이에요. 전날 종가에서 위아래 30%까지예요. 미국 주식에는 이런 하루 가격 제한이 없어요.',
    example:'전날 종가가 1만원이면 그날은 7천원에서 1만3천원 사이에서만 거래돼요(호가 단위에 맞춰 조정돼요).',
    source:KRX_URL,related:['vi','circuit-breaker']},
  {id:'circuit-breaker',title:'서킷브레이커 · 시장 전체 거래를 잠시 멈추는 장치',aliases:['서킷브레이커'],
    meaning:'주가지수가 짧은 시간에 크게 떨어지면 시장 전체의 거래를 잠시 멈추는 장치예요. 한국은 코스피·코스닥 지수가 전날보다 8%, 15%, 20% 떨어지는 단계마다 발동 조건이 있고, 미국도 S&P 500 지수의 하락 폭에 따라 비슷한 장치가 있어요.',
    example:'거래를 잠시 멈추면 투자자가 정보를 확인할 시간이 생겨요. 멈춘 뒤 가격이 어느 방향으로 갈지는 알 수 없어요.',
    source:CIRCUIT_RULE_URL,related:['sidecar','price-limit']},
  {id:'vi',title:'변동성완화장치(VI) · 한 종목을 잠시 식히는 장치',aliases:['변동성완화장치','VI'],
    meaning:'한국 주식시장에서 한 종목의 가격이 짧은 시간에 크게 움직이면, 약 2분 동안 주문을 모았다가 한 가격으로 체결하는 방식(단일가 매매)으로 바꾸는 장치예요. 거래가 멈추는 것은 아니에요.',
    example:'가격이 갑자기 크게 오르던 종목에 VI가 걸리면 2분 동안 주문이 쌓인 뒤 한 번에 체결돼요.',
    source:KRX_URL,related:['call-auction','price-limit']},
  {id:'call-auction',title:'동시호가 · 주문을 모아 한 가격으로 체결하는 방식',aliases:['동시호가','단일가 매매','단일가매매'],
    meaning:'일정 시간 동안 들어온 주문을 모았다가 한 가격으로 한꺼번에 체결하는 방식이에요. 한국 주식시장은 장 시작 전(오전 8시 30분~9시)과 장 마감 직전(오후 3시 20분~3시 30분)에 이 방식으로 시가와 종가를 정해요.',
    example:'장 시작 전에 낸 주문은 오전 9시에 정해지는 시가에 한꺼번에 체결될 수 있어요.',
    source:KRX_URL,related:['vi','quote']},
  {id:'short-sale',title:'공매도 · 빌린 주식을 먼저 파는 거래',aliases:['공매도'],
    meaning:'주식을 빌려 먼저 팔고 나중에 사서 갚는 거래예요. 가격이 내려가면 이익, 오르면 손실이 나요. 한국에서는 주식을 빌리지 않고 먼저 파는 무차입 공매도가 금지돼 있어요.',
    example:'1만원에 빌려 판 주식을 8천원에 사서 갚으면 2천원 이익, 1만2천원에 사서 갚으면 2천원 손실이에요(비용 제외).',
    source:LAW_SHORT_SALE,related:['stock-price']},
  {id:'margin',title:'신용거래·반대매매 · 빌린 돈으로 사는 거래',aliases:['신용거래','신용융자','미수거래','반대매매'],
    meaning:'증권사에서 돈을 빌려 주식을 사는 거래예요. 주가가 내려 담보 가치가 정해진 기준보다 낮아지거나 기한 안에 갚지 못하면, 증권사가 주식을 강제로 팔 수 있어요(반대매매). 손실이 내 돈의 하락률보다 커져요.',
    example:'내 돈 100만원에 100만원을 빌려 200만원어치를 샀다면, 주가가 20% 내려도 내 돈 기준 손실은 40%예요(이자 제외).',
    source:`${INVESTOR_GLOSSARY}/margin-account`,related:['leverage','settlement']},
  {id:'settlement',title:'결제일 · 주식과 대금이 실제로 오가는 날',aliases:['결제일','D+2','T+2'],
    meaning:'주식을 사고판 뒤 주식과 대금을 실제로 주고받는 날이에요. 한국 주식은 거래한 날로부터 2영업일 뒤에 결제돼요. 그래서 판 돈을 그날 바로 출금하지 못할 수 있어요.',
    example:'월요일에 판 주식 대금은 수요일에 결제돼요. 그 사이 휴일이 있으면 더 늦어져요.',
    source:KRX_URL,related:['margin','ex-dividend']},
  {id:'market-cap',title:'시가총액 · 회사 전체 주식의 시장 가격',aliases:['시가총액','시총'],
    meaning:'주가에 발행된 주식 수를 곱한 값이에요. 시장이 그 회사 주식 전체에 매기는 가격이라, 한 주 가격보다 회사 규모를 비교할 때 더 알맞아요.',
    example:'주가 1만원에 주식이 1억 주라면 시가총액은 1조원이에요.',
    source:`${INVESTOR_GLOSSARY}/market-capitalization`,related:['stock-price','eps']},
  {id:'eps',title:'주당순이익(EPS) · 주식 한 주가 번 이익',aliases:['주당순이익','EPS'],
    meaning:'회사의 순이익을 주식 수로 나눈 값이에요. 주가를 이 값으로 나누면 PER이 돼요.',
    example:'순이익이 100억원이고 주식이 1천만 주라면 EPS는 1,000원이에요.',
    source:`${INVESTOR_GLOSSARY}/earnings-share`,related:['pbr','roe','market-cap']},
  {id:'pbr',title:'PBR · 주가를 장부상 순자산과 비교한 값',aliases:['PBR','주가순자산비율'],
    meaning:'주가를 한 주당 순자산(자산에서 빚을 뺀 장부상 금액)으로 나눈 값이에요. 1보다 낮으면 장부상 순자산보다 시장 가격이 낮다는 뜻이지만, 그것만으로 싸다고 단정할 수는 없어요.',
    example:'한 주당 순자산이 2만원이고 주가가 1만원이면 PBR은 0.5배예요.',
    source:statementsSource,related:['eps','roe']},
  {id:'roe',title:'ROE · 자기자본으로 낸 이익의 비율',aliases:['ROE','자기자본이익률'],
    meaning:'순이익을 자기자본(주주의 몫)으로 나눈 비율이에요. 주주가 맡긴 돈으로 1년에 얼마를 벌었는지 볼 때 써요. 빚을 늘려도 높아질 수 있어서 빚의 크기도 함께 살펴요.',
    example:'자기자본 1,000억원으로 순이익 100억원을 내면 ROE는 10%예요.',
    source:statementsSource,related:['eps','pbr']},
  {id:'paid-in-increase',title:'유상증자 · 새 주식을 팔아 돈을 모으기',aliases:['유상증자'],
    meaning:'회사가 새 주식을 발행해 투자자에게 돈을 받고 파는 거예요. 회사는 자금을 얻지만 주식 수가 늘어 기존 주주의 몫이 작아질 수 있어요. 모은 돈을 어디에 쓰는지가 중요해요.',
    example:'주식이 100만 주인 회사가 20만 주를 새로 팔면 전체 주식은 120만 주가 돼요.',
    source:LAW_NEW_SHARES,related:['bonus-issue','disclosure']},
  {id:'bonus-issue',title:'무상증자 · 새 주식을 돈 없이 나눠 주기',aliases:['무상증자'],
    meaning:'회사가 쌓아 둔 준비금을 자본금으로 옮기면서 주주에게 새 주식을 돈을 받지 않고 나눠 주는 거예요. 주식 수는 늘지만 회사에 새 돈이 들어오지 않아서, 이론적으로 전체 가치는 그대로예요.',
    example:'1주당 1주를 나눠 주면 10주가 20주가 되고, 한 주 가격은 그만큼 낮게 조정돼요.',
    source:LAW_BONUS_ISSUE,related:['paid-in-increase','stock-split']},
  {id:'buyback',title:'자사주 매입·소각 · 회사가 자기 주식을 사들이기',aliases:['자사주 매입','자사주 소각','자기주식','자사주'],
    meaning:'회사가 자기 회사 주식을 시장에서 사들이는 거예요. 사들인 주식을 없애면(소각) 전체 주식 수가 줄어요. 한국에서는 2026년 3월부터 산 주식을 1년 안에 소각하는 것이 원칙이고, 주주총회가 승인하면 갖고 있거나 처분할 수 있어요.',
    example:'주식 100만 주 가운데 10만 주를 사서 소각하면 90만 주가 돼요. 이익이 같다면 주당순이익은 늘어나요.',
    source:LAW_BUYBACK,related:['eps','market-cap']},
  {id:'disclosure',title:'공시 · 회사가 투자자에게 알리는 공식 정보',aliases:['공시','전자공시','DART'],
    meaning:'회사가 투자자가 알아야 할 정보(실적, 증자, 사채 발행, 계약, 소송 등)를 정해진 방식으로 공개하는 거예요. 한국은 금융감독원 전자공시시스템(DART)에서, 미국은 SEC 사이트에서 볼 수 있어요.',
    example:'회사가 전환사채를 발행하기로 하면 금액, 전환가격, 조정 조건을 공시로 알려요.',
    source:DART_URL,related:['paid-in-increase','convertible-bond']},
  // 같은 이익도 누가 언제 말했는지에 따라 숫자가 다르다(2026-12-27 초보자들이 가장 많이 찾은 주제). 뜻은 거래소 공정공시 안내와 실제 공시 문구, 자본시장연구원 보고서로 확인했다.
  {id:'article-numbers',title:'기사 속 숫자 · 누가 언제 말한 숫자인지 구분하기',aliases:['기사 속 숫자','숫자의 출처'],
    meaning:'같은 회사의 같은 해 이익도 누가 언제 말했는지에 따라 숫자가 달라요. 회사가 앞날을 내다본 전망(가이던스), 증권사들의 예상을 평균 낸 값(컨센서스), 회사가 먼저 계산해 알린 숫자(잠정실적), 회계법인이 살펴본 보고서의 숫자(확정실적)로 나눠 봐요.',
    example:'시험에 빗대면 목표 점수, 선생님들의 예상 점수, 가채점 점수, 성적표 점수와 비슷해요. 기사에 "예상보다 10억원 많았다"고 나오면 어느 두 숫자를 견준 말인지 봐요. "업계에 따르면"처럼 누가 말했는지 알기 어려운 숫자는 회사 공시에도 있는지 확인해요.',
    source:KRX_FAIR_DISCLOSURE,related:['consensus','preliminary-results','concept:가이던스','disclosure']},
  {id:'consensus',title:'컨센서스 · 증권사 예상을 평균 낸 숫자',aliases:['컨센서스','시장 예상치','시장 전망치'],
    meaning:'여러 증권사의 분석가가 내놓은 실적 예상을 평균 낸 숫자예요. 회사가 한 약속도, 확인된 실적도 아니에요. 실적이 나오면 이 숫자와 견줘서 예상보다 좋았는지 나빴는지 말해요. 분석가들이 예상을 고치면 함께 바뀌어요.',
    example:'증권사 세 곳이 영업이익을 100억원, 110억원, 120억원으로 예상했다면 컨센서스는 110억원이에요. 발표한 이익이 지난해보다 늘었어도 110억원보다 적으면 기사에는 "예상을 밑돌았다"고 나와요.',
    source:KCMI_ANALYSTS,related:['article-numbers','concept:가이던스','preliminary-results']},
  {id:'preliminary-results',title:'잠정실적 · 회사가 먼저 계산해 알린 실적',aliases:['잠정실적','잠정 실적','확정실적','확정 실적'],
    meaning:'분기나 한 해가 끝난 뒤, 회계법인이 다 살펴보기 전에 회사가 먼저 계산해 알린 매출과 이익이에요. 나중에 나오는 보고서의 숫자(확정실적)와 조금 다를 수 있고, 공시에도 그렇게 적혀 있어요.',
    example:'1월에 잠정실적으로 영업이익 120억원을 알린 회사가, 3월에 낸 사업보고서에는 118억원으로 적을 수 있어요.',
    source:KRX_FAIR_DISCLOSURE,related:['article-numbers','disclosure','consensus']},
  {id:'ex-dividend',title:'배당락 · 배당 받을 권리가 빠진 날',aliases:['배당락','배당기준일'],
    meaning:'배당을 받을 주주가 정해진 뒤 그 권리가 없는 상태로 거래가 시작되는 걸 말해요. 이날 주가는 이론적으로 배당만큼 낮아질 수 있어요. 한국 주식은 결제에 2영업일이 걸려서, 배당기준일 2영업일 전까지 사야 주주가 돼요.',
    example:'한 주당 500원을 주는 주식이 1만원이었다면, 배당락일에는 다른 변화가 없다는 가정에서 9,500원 근처에서 시작할 수 있어요.',
    source:KRX_URL,related:['concept:배당','settlement']},
  {id:'ipo',title:'공모주·IPO · 처음으로 주식을 팔고 상장하기',aliases:['공모주','기업공개','IPO'],
    meaning:'회사가 처음으로 주식을 일반 투자자에게 팔고 거래소에 상장하는 걸 기업공개(IPO)라고 해요. 이때 파는 주식이 공모주예요. 청약해도 원하는 만큼 받지 못할 수 있고, 상장 뒤 가격은 공모가보다 낮아질 수도 있어요.',
    example:'공모가가 2만원인 주식이 상장 첫날 3만원에 거래될 수도, 1만5천원에 거래될 수도 있어요.',
    source:`${INVESTOR_GLOSSARY}/initial-public-offering-ipo`,related:['disclosure','market-cap']},
  {id:'trading-halt',title:'거래정지·관리종목 · 거래가 멈추거나 경고를 받은 종목',aliases:['거래정지','매매거래정지','관리종목','상장폐지'],
    meaning:'중요한 공시가 나오거나 문제가 생기면 거래소가 한 종목의 거래를 멈출 수 있어요(거래정지). 실적이나 재무 상태가 기준에 못 미치면 관리종목으로 지정하고, 개선되지 않으면 상장폐지될 수 있어요.',
    example:'거래가 멈춘 동안에는 사거나 팔 수 없어서, 다시 열린 뒤 가격이 크게 달라져 있을 수 있어요.',
    source:KRX_URL,related:['disclosure','investment-warning']},
  {id:'investment-warning',title:'투자주의·경고·위험 · 과열 종목에 붙는 단계',aliases:['투자주의종목','투자경고종목','투자위험종목','투자주의','투자경고','투자위험'],
    meaning:'가격이 짧은 기간에 지나치게 오르거나 특정 계좌에 거래가 몰리면 한국거래소가 투자자에게 알리려고 지정하는 단계예요. 투자주의, 투자경고, 투자위험 순으로 올라가고, 경고·위험 단계에서는 거래가 잠시 멈추거나 신용거래가 제한될 수 있어요.',
    example:'며칠 사이 가격이 몇 배로 뛴 종목이 투자경고로 지정되면, 그 뒤에도 더 오르면 하루 거래가 멈출 수 있어요.',
    source:KRX_URL,related:['trading-halt','margin']},
  {id:'extended-hours',title:'프리마켓·애프터마켓 · 정규장 앞뒤에 열리는 거래',aliases:['프리마켓','애프터마켓','시간외 거래','장전 거래','장후 거래'],
    meaning:'정규장이 열리기 전과 닫힌 뒤에 열리는 거래 시간이에요. 미국 정규장은 한국 시간으로 밤 11시 30분~다음 날 오전 6시(미국 서머타임 기간에는 한 시간 빠름)이고, 그 앞이 프리마켓, 뒤가 애프터마켓이에요. 한국에서는 넥스트레이드가 오전 8시에 프리마켓을 열고, 2026년 9월 14일부터는 한국거래소에도 오후 4시~저녁 8시 애프터마켓이 있어요. 거래하는 사람이 적어 가격이 크게 움직이거나 원하는 가격에 체결되지 않을 수 있어요.',
    example:'미국 기업이 정규장이 끝난 뒤 실적을 발표하면, 애프터마켓에서 가격이 먼저 크게 움직이기도 해요.',
    source:`${INVESTOR_GLOSSARY}/after-hours-trading`,related:['day-market','quote']},
  {id:'day-market',title:'주간거래·대체거래소 · 한국 낮에 미국 주식을 사고파는 시간',aliases:['주간거래','데이마켓','대체거래소'],
    meaning:'한국 낮 시간(보통 오전 10시~오후 6시)에 미국 주식을 거래하는 시간이에요. 원래는 정규거래소 밖의 별도 거래 시장인 대체거래소에서만 열렸고, 2026년 12월 7일부터는 오전 11시부터 나스닥 등 정규거래소도 함께 열려요. 한국에도 넥스트레이드라는 대체거래소가 있어요.',
    example:'한국 시간 점심때 미국 기업 소식이 나오면, 이제 대체거래소뿐 아니라 정규거래소에서도 사고팔 수 있어요. 시간과 주문 방식은 증권사마다 달라요.',
    source:`${INVESTOR_GLOSSARY}/alternative-trading-systems-atss`,related:['extended-hours','nyse']},
  {id:'etn',title:'ETN · 증권사가 지수 수익을 약속하는 상품',aliases:['ETN','상장지수증권'],
    meaning:'증권사가 정해진 지수의 수익률을 주겠다고 약속하고 발행하는 상품이에요. 주식처럼 거래소에서 사고팔 수 있어요. ETF는 펀드가 실제 자산을 담지만, ETN은 발행한 증권사의 약속이라 그 증권사가 어려워지면 약속을 지키지 못할 위험(신용위험)이 있어요.',
    example:'같은 지수를 따라가는 ETF와 ETN이 있어도, ETN은 발행 증권사의 신용 상태도 함께 봐야 해요. 만기가 있어서 만기가 되면 정해진 방식으로 정산돼요.',
    source:LAW_SECURITIES,related:['etf','index','leverage']},
  {id:'adr',title:'ADR · 미국에서 거래되는 외국 회사 주식 증서',aliases:['ADR','주식예탁증서'],
    meaning:'외국 회사의 주식을 은행이 맡아 두고, 그 주식을 대신하는 증서를 미국 거래소에서 달러로 사고팔 수 있게 만든 거예요. 미국에서 거래되는 TSMC나 알리바바 같은 외국 회사 주식이 이런 방식으로 거래돼요.',
    example:'ADR 1주가 원래 주식 몇 주에 해당하는지는 회사마다 달라요. 원래 주식의 가격, 환율, 보관 수수료가 ADR 가격에 영향을 줘요.',
    source:`${INVESTOR_GLOSSARY}/american-depositary-receipts-adrs`,related:['stock','fx','nyse']},
  {id:'preferred-stock',title:'우선주 · 배당 등에 우선 조건이 붙은 주식',aliases:['우선주'],
    meaning:'배당이나 회사를 정리할 때 남은 재산을 나누는 순서에서 보통주보다 먼저 받는 조건이 붙을 수 있는 주식이에요. 대신 주주총회에서 의결권이 없는 경우가 많아요. 한국에서는 종목 이름 끝에 \'우\'가 붙어 거래되기도 해요(예: 삼성전자우).',
    example:'같은 회사의 보통주와 우선주는 가격이 다를 수 있고, 배당 조건도 회사마다 달라서 공시로 조건을 확인해요.',
    source:LAW_CLASS_SHARES,related:['stock','concept:배당','disclosure']},
  // Economic releases beginners ask the assistant about (2026-12-11: FOMC was on the 경제 일정 page but not in the dictionary).
  {id:'fed',title:'연준 · 미국의 중앙은행',aliases:['연준','연방준비제도','Fed'],
    meaning:'미국의 중앙은행이에요. 물가가 너무 빨리 오르지 않고 일자리가 유지되도록 금리와 돈의 흐름을 조절하는 일을 해요. 기준금리는 연준 안의 회의인 FOMC에서 정해요.',
    example:'뉴스에서 "연준이 금리를 동결했다"는 말은 FOMC 회의에서 기준금리 목표 범위를 바꾸지 않기로 했다는 뜻이에요.',
    source:'https://www.federalreserve.gov/aboutthefed.htm',related:['fomc','policy-rate','interest']},
  {id:'fomc',title:'FOMC · 미국 기준금리를 정하는 회의',aliases:['FOMC','연방공개시장위원회'],
    meaning:'연준에서 기준금리의 목표 범위와 앞으로의 통화정책 방향을 정하는 회의예요. 정기 회의는 1년에 여덟 번 열리고, 결정은 미국 동부 시간 오후 2시, 한국 시간으로는 다음 날 새벽 3시나 4시쯤 발표돼요.',
    example:'결정이 발표되면 금리를 올렸는지·그대로 뒀는지·내렸는지와 함께 의장 기자회견에서 다음 결정에 대한 설명을 봐요. 이미 예상된 결정이면 발표 뒤 시장 움직임이 크지 않을 수도 있어요.',
    source:'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',related:['fed','policy-rate','dot-plot','cpi']},
  {id:'policy-rate',title:'기준금리 · 중앙은행이 정하는 금리',aliases:['기준금리','정책금리'],
    meaning:'중앙은행이 정책으로 정하는 금리예요. 은행의 대출·예금 금리가 이 금리를 출발점으로 움직여서, 회사가 돈을 빌리는 비용과 가계의 이자 부담에 영향을 줄 수 있어요. 미국은 FOMC, 한국은 한국은행 금융통화위원회가 정해요.',
    example:'기준금리가 오르면 돈을 많이 빌린 회사는 이자 비용이 늘 수 있어요. 다만 회사마다 빚의 크기와 조건이 달라 같은 영향을 받지는 않아요.',
    source:'https://www.federalreserve.gov/aboutthefed/fedexplained/monetary-policy.htm',related:['interest','fomc','fed']},
  {id:'cpi',title:'CPI · 소비자물가지수',aliases:['CPI','소비자물가지수'],
    meaning:'소비자가 사는 상품과 서비스의 가격이 평균적으로 얼마나 변했는지 보여주는 지표예요. 미국 CPI는 노동통계국이 매달 발표하고, 연준이 금리를 정할 때 살펴보는 물가 자료 중 하나예요.',
    example:'상승률이 낮아졌다는 말은 물가가 내려갔다는 뜻이 아니라 덜 빠르게 올랐다는 뜻이에요. 변동이 큰 식료품·에너지를 뺀 근원 물가도 함께 봐요.',
    source:'https://www.bls.gov/cpi/questions-and-answers.htm',related:['fomc','policy-rate']},
  {id:'dot-plot',title:'점도표 · FOMC 위원들의 금리 예상을 점으로 찍은 표',aliases:['점도표'],
    meaning:'FOMC 위원 한 명 한 명이 앞으로 적절하다고 보는 기준금리 수준을 점 하나씩으로 찍어 모은 표예요. 1년에 네 번, 경제 전망 자료와 함께 발표돼요. 위원들의 예상이지 약속은 아니에요.',
    example:'점들이 지난번보다 낮은 쪽에 모이면 위원들이 금리를 더 낮게 볼 수 있다는 뜻으로 읽혀요. 실제 결정은 그 뒤의 물가와 고용 자료에 따라 달라질 수 있어요.',
    source:'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',related:['fomc','policy-rate']},
  ...LEARNING_TERMS.flatMap(([word,id])=>{
    const lesson=STOCK_LESSONS.find(item=>item.id===id),meaning=CONCEPT_DEFINITIONS[word];
    return lesson&&meaning?[{id:`concept:${word}`,title:word,aliases:[word],meaning,example:lesson.example,source:lesson.source}]:[];
  }),
];
const byId=new Map(FINANCIAL_TERMS.map(term=>[term.id,term]));
const aliasOwners=new Map<string,{word:string;id:string}>();
for(const term of FINANCIAL_TERMS)for(const word of term.aliases)if(!aliasOwners.has(word.toLowerCase()))aliasOwners.set(word.toLowerCase(),{word,id:term.id});
export const financialTerm=(id:string)=>byId.get(id);

/**
 * What may follow a term inside the same written word: particles and copula endings (주가가, 채권이라는, ETF예요),
 * the plural 들, and two suffixes that keep the term's own meaning (매출액, 배당금). Anything else means the term is
 * only part of a different word (매출채권 is receivables, 주식사전 is the dictionary, 금리인하 is a policy move).
 */
const TERM_ENDINGS=[
  '이었어요','였어요','이에요','예요','입니다','이었던','이지만','이라서','이라고','이라는','이라며','이라면','이니까','이었다','인가요','인데요','일까요',
  '에서는','에서도','에서의','에게는','에게도','으로는','으로도','으로써','으로서','까지는','까지도','부터는',
  '이다','였다','였던','이죠','인데','인지','인가','라서','라고','라는','라며','라면','이란','이며','이고','이면','이자','이나','이든','이라','이야','이지','일까',
  '에서','에게','에는','에도','에의','으로','로는','로도','로써','로서','와의','과의','와는','과는','와도','과도','처럼','보다','까지','부터','마다','조차','마저',
  '만큼','대로','이랑','하고','한테','만을','만이','만의','밖에',
  '이','가','은','는','을','를','의','와','과','도','만','로','에','께','란','라','며','고','면','나','랑','인','일','뿐','요',
];
/** 하다·되다 forms after a noun keep the noun's meaning (분산해, 분산된, 희석돼요). */
const TERM_VERBS='하(?:다|고|는|면|며|지|게|기|여|자)?|해(?:요|서|도|야)?|했(?:어요|다|던|지만|고)?|한|할|함|되(?:다|고|는|면|며|지|어|었)?|돼(?:요|서|도)?|됐(?:어요|다|던|지만|고)?|된|될|됨';
const TERM_ENDING=`(?:${TERM_ENDINGS.join('|')})`;
// Up to two stacked particles (주가로만, 금리에서도) or one verb form.
const TERM_SUFFIX=new RegExp(`^(?:액|금)?(?:들)?(?:${TERM_VERBS}|${TERM_ENDING}${TERM_ENDING}?)?$`);
const HANGUL=/[가-힣]/, LATIN=/[A-Za-z]/, DIGIT=/[0-9]/;
/**
 * A term links only as a whole written word. A Korean term needs nothing word-like right before it (선물가격, 125주가)
 * and only an ending right after it (매출채권, 주식사전). A Latin or numeric term only needs neighbours of a different
 * script, since 채권ETF or 나스닥100ETF already show where the word ends.
 */
function wholeTerm(text:string,word:string,index:number) {
  const before=text[index-1]??'', after=text.slice(index+word.length), next=after[0]??'';
  const first=word[0], last=word[word.length-1];
  if(HANGUL.test(first)?HANGUL.test(before)||LATIN.test(before)||DIGIT.test(before):LATIN.test(first)?LATIN.test(before):DIGIT.test(before)||LATIN.test(before))return false;
  if(LATIN.test(last))return !LATIN.test(next);
  if(DIGIT.test(last))return !DIGIT.test(next);
  return TERM_SUFFIX.test(after.match(/^[가-힣]+/)?.[0]??'');
}

/**
 * Longest phrase wins: NYSE 반도체지수 opens its own definition, not three nested links.
 * A term never links when it is only a fragment of a longer word (2026-12-02 re-check: 선물가격 linked 물가,
 * 매출채권 linked 매출·채권, 외국채권 linked 국채, 반도체주가 linked 주가).
 */
/**
 * Words so basic that underlining them in every paragraph only adds noise (2026-12-07: 주식 was underlined three
 * times in one answer). They stay in the dictionary and still claim their phrase, but are not shown as links.
 */
export const AUTO_LINK_SKIP=new Set(['stock']);

export function financialTermMatches(text:string,current?:string) {
  const lower=text.toLowerCase();
  const candidates=[...aliasOwners.values()].flatMap(({word,id})=>{
    const found=[];
    for(let index=lower.indexOf(word.toLowerCase());index>=0;index=lower.indexOf(word.toLowerCase(),index+word.length)) {
      if(!wholeTerm(text,word,index))continue;
      found.push({id,word:text.slice(index,index+word.length),index});
    }
    return found;
  }).sort((a,b)=>a.index-b.index||b.word.length-a.word.length);
  const chosen:typeof candidates=[],seen=new Set<string>();let end=0;
  for(const match of candidates) {
    if(match.index<end)continue;
    // Even a repeated or currently open term owns its full phrase.
    end=match.index+match.word.length;
    if(match.id===current||seen.has(match.id)||AUTO_LINK_SKIP.has(match.id))continue;
    chosen.push(match);seen.add(match.id);
  }
  return chosen;
}

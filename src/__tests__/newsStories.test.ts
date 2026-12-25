import { describe, expect, it } from 'vitest';
import { companyNewsRule } from '@/lib/companyNewsRule';
import { leadStories } from '@/lib/newsStories';

const NOW = Date.parse('2026-12-25T09:00:00Z');
interface Row { title: string; source: string; pubDate: string; aboutOther?: true; templated?: true }
const row = (hoursAgo: number, title: string, source = `매체 ${hoursAgo}`, marks: Pick<Row, 'aboutOther' | 'templated'> = {}): Row => ({ title, source, pubDate: new Date(NOW - hoursAgo * 3600000).toUTCString(), ...marks });
const lead = (rows: Row[], names: readonly string[] = ['마이크론', 'Micron']) => leadStories(rows, names).map(item => item.title);

describe('종목 화면의 다섯 자리', () => {
  // 2026-12-25 비욘드 미트: 창업자 해임이 법률사무소 안내와 시황에 밀렸다.
  it('가장 새 기사 다음에 여러 곳이 다룬 일을 두고, 새 기사와 번갈아 고른다', () => {
    expect(lead([
      row(1, '마이크론, 지역 대학에 장비 기증'), row(5, '마이크론, 신입 사원 공개 채용'), row(9, '마이크론, 사내 봉사단 발족'), row(12, '마이크론, 겨울 안전 점검'),
      row(60, '마이크론 최고경영자 전격 교체, 후임에 재무 책임자'), row(62, '마이크론 최고경영자 교체… 후임 재무 책임자 선임'), row(64, '최고경영자 교체한 마이크론, 후임은 재무 책임자'),
      row(90, '마이크론, 일본 공장 화재로 가동 중단'), row(91, '마이크론 일본 공장 화재, 가동 중단'),
    ]).slice(0, 5)).toEqual(['마이크론, 지역 대학에 장비 기증', '마이크론 최고경영자 전격 교체, 후임에 재무 책임자', '마이크론, 신입 사원 공개 채용', '마이크론, 일본 공장 화재로 가동 중단', '마이크론, 사내 봉사단 발족']);
  });

  it('첫 자리는 가격만 말하는 기사여도 가장 새 기사다', () => {
    expect(lead([row(1, '마이크론 주가 2.1% 하락 마감'), row(30, '마이크론, 아이다호 새 공장 가동')])).toEqual(['마이크론 주가 2.1% 하락 마감', '마이크론, 아이다호 새 공장 가동']);
  });

  it('같은 일은 다섯 자리에 한 번만 둔다', () => {
    const rows = [row(1, '하나금융, 3총괄 체제로 조직개편…책임경영 고삐'), row(2, '하나금융, 3총괄 체제로 조직개편'), row(3, '조직개편한 하나금융, 총괄 체제로 전환'), row(20, '하나금융, 자사주 소각 결정'), row(30, '하나금융, 인도네시아 법인 증자'), row(40, '하나금융, 청년 창업 지원'), row(50, '하나금융, 해외 송금 수수료 인하')];
    expect(lead(rows, ['하나금융'])).toEqual([rows[0], rows[3], rows[4], rows[5], rows[6], rows[1], rows[2]].map(item => item.title));
  });

  it('제목이 같은 기사는 띄어쓰기와 문장 부호가 달라도 가장 새것만 남긴다', () => {
    expect(lead([row(3, '마이크론, 공급 계약 체결', '나중'), row(1, '마이크론 공급계약 체결', '먼저')])).toEqual(['마이크론 공급계약 체결']);
  });

  it('가격만 말하거나 전망을 앞세운 제목은 있었던 일이 모자랄 때만 앞의 다섯 자리에 온다', () => {
    const price = row(2, '마이크론 주가 3.2% 상승'), outlook = row(3, '마이크론 목표주가 200달러'), events = [row(1, '마이크론, 배당 유지'), row(40, '마이크론, 아이다호 새 공장 가동'), row(50, '마이크론, 일본 법인 설립'), row(60, '마이크론, 특허 소송 승소'), row(70, '마이크론, 새 재무 책임자 선임')];
    expect(lead([...events, price, outlook])).toEqual([...events, price, outlook].map(item => item.title));
    expect(lead([...events.slice(0, 3), price, outlook])).toEqual([...events.slice(0, 3), price, outlook].map(item => item.title));
  });

  it('있었던 일이 모자라면 가격 기사, 그다음 전망 기사 차례로 채운다', () => {
    const rows = [row(1, '마이크론, 배당 유지'), row(2, '마이크론 목표주가 200달러'), row(3, '마이크론 주가 3.2% 상승'), row(4, '마이크론 주가 전망'), row(5, '마이크론 1.1% 하락 마감'), row(6, '마이크론 주가 보합')];
    expect(lead(rows)).toEqual([0, 2, 4, 5, 1, 3].map(index => rows[index].title));
  });

  it('여러 곳이 다룬 일은 매체 수로 세고, 가격만 말하는 제목은 세지 않는다', () => {
    const once = [row(50, '마이크론, 대만 공장 증설 착수', '한 매체'), row(51, '마이크론 대만 공장 증설 본격 착수', '한 매체')];
    const priced = [row(52, '마이크론, 크리스마스 앞둔 뉴욕 증시서 3.1% 상승'), row(53, '크리스마스 앞둔 뉴욕 증시, 마이크론 3% 상승 마감')];
    const rows = [row(1, '마이크론, 배당 유지'), row(2, '마이크론, 새 재무 책임자 선임'), row(3, '마이크론, 특허 소송 승소'), row(4, '마이크론, 아이다호 새 공장 가동'), row(5, '마이크론, 일본 법인 설립')];
    expect(lead([...rows, ...once, ...priced]).slice(0, 5)).toEqual(rows.map(item => item.title));
  });

  it('더 많은 매체가 다룬 일이 먼저고, 그 일을 전한 기사 가운데 가장 새것을 고른다', () => {
    const two = [row(20, '마이크론, 대만 공장 증설 착수'), row(21, '마이크론 대만 공장 증설 본격 착수')], three = [row(70, '마이크론, 미 정부 보조금 확정'), row(71, '미 정부 보조금 확정된 마이크론'), row(72, '마이크론 보조금 확정, 미 정부 발표')];
    expect(lead([row(1, '마이크론, 배당 유지'), row(2, '마이크론, 특허 소송 승소'), ...two, ...three]).slice(0, 4)).toEqual(['마이크론, 배당 유지', three[0].title, '마이크론, 특허 소송 승소', two[0].title]);
  });

  it('여섯째부터는 새로 나온 순이고, 다른 회사 기사와 틀에 맞춘 글은 새것이어도 맨 뒤다', () => {
    const own = [1, 2, 3, 4, 5, 6, 7].map((hours, index) => row(hours * 10, `마이크론, ${['배당 유지', '새 공장 가동', '일본 법인 설립', '특허 소송 승소', '재무 책임자 선임', '대학 장비 기증', '안전 점검 실시'][index]}`));
    const other = row(1, '삼성전자 급등…마이크론 고객 이동 기대', '매체', { aboutOther: true }), chart = row(0.5, '마이크론 주가, 저항선 부근 횡보', '매체', { templated: true });
    expect(lead([chart, other, ...own])).toEqual([...own.map(item => item.title), other.title, chart.title]);
  });

  it('회사 이름과 어느 기사에나 있는 말이 같다고 같은 일로 묶지 않는다', () => {
    const rows = [row(1, '마이크론, 오늘 장중 신고가 돌파… 배당 확정'), row(2, '마이크론, 오늘 장중 신고가 돌파… 법인 설립'), row(3, '마이크론 테크놀로지, 특허 소송 승소'), row(4, '마이크론 테크놀로지, 재무 책임자 선임')];
    expect(lead(rows, ['마이크론', '마이크론 테크놀로지'])).toEqual(rows.map(item => item.title));
  });

  it('같은 일로 볼 제목이 여럿이면 더 많이 겹치는 쪽에 넣는다', () => {
    const plant = row(3, '마이크론 대만 공장 증설에 신규 장비 도입 검토'), fire = row(4, '마이크론 대만 공장 화재로 생산 라인 중단'), short = row(5, '마이크론 대만 공장 화재');
    // 짧은 제목은 두 기사와 모두 겹친다. 화재 기사와 한 묶음이라야 두 곳이 다룬 일이 되어 증설 기사보다 앞에 온다.
    expect(lead([row(1, '마이크론, 배당 유지'), plant, fire, short])).toEqual(['마이크론, 배당 유지', fire.title, plant.title, short.title]);
    const newerFire = { ...fire, pubDate: row(2, '').pubDate };
    expect(lead([row(1, '마이크론, 배당 유지'), newerFire, plant, short])).toEqual(['마이크론, 배당 유지', fire.title, plant.title, short.title]);
  });

  it('한 낱말만 같으면 다른 일로, 짧은 제목의 40%를 넘는 두 낱말이 같으면 같은 일로 본다', () => {
    const apart = ['마이크론, 배당 유지', '마이크론, 공장 화재', '마이크론, 공장 증설', '마이크론, 특허 소송 승소'].map((title, index) => row(index + 1, title));
    expect(lead(apart)).toEqual(apart.map(item => item.title));
    const same = ['마이크론, 배당 유지', '마이크론, 재무 책임자 교체', '재무 책임자 바꾼 마이크론', '마이크론, 특허 소송 승소'].map((title, index) => row(index + 1, title));
    expect(lead(same)).toEqual([same[0], same[1], same[3], same[2]].map(item => item.title));
  });

  const sameName: [string, string[], string[]][] = [
    ['붙여 쓴 이름', ['일라이 릴리', 'Eli Lilly'], ['일라이릴리, 배당 유지', '일라이릴리, 비만약 공장 착공', '일라이릴리, 공장 인력 채용', '일라이릴리, 특허 소송 승소']],
    ['짧은 이름이 든 긴 이름', ['마이크론', '마이크론 테크놀로지'], ['마이크론, 배당 유지', '마이크론 테크놀로지, 대만 공장 증설', '마이크론 테크놀로지, 대만 법인 설립', '마이크론, 특허 소송 승소']],
    ['대문자로 쓴 영어 이름', ['마이크론', 'Micron'], ['Micron names finance chief', 'MICRON opens Texas lab', 'MICRON sells Texas land', 'Micron wins patent suit']],
    ['괄호 속 종목 코드', ['비욘드 미트', 'Beyond Meat'], ['Beyond Meat hosts annual meeting', 'Beyond Meat (NASDAQ: BYND) opens Texas test kitchen', 'Beyond Meat (NASDAQ: BYND) shuts Texas plant', 'Beyond Meat names finance chief']],
  ];
  it.each(sameName)('%s 하나가 더 같다고 같은 일로 묶지 않는다', (_, names, titles) => {
    expect(lead(titles.map((title, index) => row(index + 1, title)), names)).toEqual(titles);
  });

  it('이 회사 기사가 모자라도 다른 회사 기사로 다섯 자리를 채우지 않는다', () => {
    const price = row(1, '마이크론 주가 2.1% 하락 마감'), outlook = row(30, '마이크론 목표주가 200달러');
    const other = row(2, '삼성전자, 마이크론 고객사와 공급 계약', '매체', { aboutOther: true }), chart = row(0.5, '마이크론 주식 움직였습니다: 변동을 뒷받침하는 사실', '매체', { templated: true });
    expect(lead([chart, other, price, outlook])).toEqual([price, outlook, other, chart].map(item => item.title));
  });

  it('한글과 영어가 아닌 글자로 쓴 제목도 서로 다른 기사로 본다', () => {
    const rows = [row(1, 'Micron、広島工場を増設'), row(2, 'Micron、四半期決算を発表')];
    expect(lead(rows)).toEqual(rows.map(item => item.title));
  });

  it('영어 제목도 같은 일끼리 묶고, 낱말로만 된 제목을 가격 기사로 보지 않는다', () => {
    const rows = [row(1, 'Beyond Meat Stock Holds Steady, but Long-Term Downtrend Persists'), row(2, 'Is Beyond Meat Stock a Bargain?'), row(5, 'Beyond Meat opens a test kitchen'), row(30, 'Beyond Meat founder removed as chief executive'), row(31, 'Beyond Meat (NASDAQ: BYND) removes founder from chief executive role')];
    expect(lead(rows, ['비욘드 미트', 'Beyond Meat'])).toEqual([rows[0], rows[3], rows[2], rows[1], rows[4]].map(item => item.title));
  });

  it('날짜순이 아닌 목록도 날짜로 다시 놓고, 받은 목록은 바꾸지 않는다', () => {
    const rows = [row(30, '마이크론, 새 공장 가동'), row(1, '마이크론, 배당 유지')], before = [...rows];
    expect(lead(rows)).toEqual(['마이크론, 배당 유지', '마이크론, 새 공장 가동']);
    expect(rows).toEqual(before);
    expect(lead([])).toEqual([]);
  });

  it('비정상적으로 긴 제목이 여럿이어도 바로 끝난다', () => {
    const long = Array.from({ length: 60 }, (_, index) => row(index + 1, `${'마이크론 '.repeat(200)}${'(a'.repeat(300)}${index} ${'공장 증설 '.repeat(200)}`)), started = performance.now();
    expect(leadStories(long, ['마이크론', 'Micron'])).toHaveLength(60);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('제목에서 이 회사를 가리키는 말', () => {
  it('국내 회사는 언론이 쓰는 이름, 미국 회사는 이름표, 상장상품은 종목 코드다', () => {
    expect(companyNewsRule('086790.KS').names).toEqual(expect.arrayContaining(['하나금융', '하나금융지주']));
    expect(companyNewsRule('LLY').names).toEqual(expect.arrayContaining(['일라이 릴리', 'Eli Lilly']));
    expect(companyNewsRule('JEPI').names).toEqual(['JEPI']);
  });

  it('흔한 낱말이어서 조심해서 읽는 이름도 뺀다', () => {
    expect(companyNewsRule('DELL').names).toContain('델');
  });
});

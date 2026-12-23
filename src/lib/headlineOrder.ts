/**
 * 회사 이름으로 찾은 기사 가운데 무엇을 맨 앞에 둘지 정한다.
 * 0 = 회사에 있었던 일, 1 = 주가 숫자만 되풀이하거나 묻기만 하는 제목, 2 = 전망·목표주가·평가·매매를 앞세운 제목.
 * 숨기지 않고 순서만 바꾼다. 2026-12-23에는 삼성전자의 첫 기사가 "28일까지 사야 받는다… 지금 주가는 적정할까"였다.
 */
const OUTLOOK = /전망|예측|시나리오|목표\s?주가|목표가|적정|저평가|고평가|밸류에이션|투자\s?의견|추천|유망|불기둥|대박|(?<![순공])매수|(?<![순공])매도|사야|살까|팔까|담아야|(?:될|오를|내릴|회복할|적정할|이을)까|살아나나|커지나|\b(?:buy|sell|overvalued|undervalued|price target|forecast|prediction|upside)\b/i;
const PRICE_ONLY = /마감\s?분석|장\s?마감$|거래\s?마쳐|수급포착|주가\s?(?:장중\s?)?[\d,.]+\s?(?:원|%)(?:대)?\s?(?:상승|하락)|주가\s?(?:상승|하락)\s?중|장중\s?\d+%대|[?？]/;

export function headlineTier(title: string): 0 | 1 | 2 {
  if (OUTLOOK.test(title)) return 2;
  return PRICE_ONLY.test(title) ? 1 : 0;
}

/** 한글 제목 먼저, 그 안에서 있었던 일 먼저. 같은 묶음 안에서는 받은 순서를 지킨다. */
export function orderHeadlines<T extends { title: string }>(items: readonly T[]): T[] {
  const weight = (title: string) => (/[가-힣]/.test(title) ? 0 : 3) + headlineTier(title);
  return items.map((item, index) => ({ item, index, weight: weight(item.title) }))
    .sort((a, b) => a.weight - b.weight || a.index - b.index).map(({ item }) => item);
}

import { STOCK_KR } from '@/config/constants';
import { formatKrwUnits } from './koreanNumber';
import { getStockCurrency, getStockIdentityKey } from './stockCurrency';

/**
 * 내 계좌가 무엇에 크게 움직이는지 — 보유 금액에서 바로 계산되는 사실만 말한다.
 *
 * 2026-12-02 토스증권 비교: 토스는 종목과 시장을 설명하지만 "내 계좌가 무엇에 흔들리는지"는 보여주지 않는다.
 * 홈의 '내 투자 구성' 줄은 "S&P500ETF 41%"처럼 숫자만 있었고(초보자 점검: 그래서 무슨 뜻인지 없음),
 * 고르게 나뉜 계좌에는 "효과 분산 3.2개 (HHI 0.21)" 같은 용어가 그대로 나왔다.
 *
 * 여기서 만드는 문장은 산수다(비중 × 변화). 오를지 내릴지, 줄여야 할지는 말하지 않는다.
 * 시세나 환율이 빠져 금액을 모르는 보유가 하나라도 있으면 비중을 만들지 않는다(null).
 */

export interface ExposureHolding {
  symbol: string;
  /** 원화 평가액. 시세·환율을 모르면 0이나 NaN으로 들어온다. */
  value: number;
  shares?: number;
  name?: string;
}

export interface AccountExposure {
  holdingCount: number;
  totalKrw: number;
  top: { symbol: string; name: string; weightPct: number; isFund: boolean };
  /** 달러로 거래되는 자산(미국 주식·ETF)의 비중과 원화 금액. */
  usd: { pct: number; valueKrw: number };
}

const FUND_NAME = /ETF|ETN|KODEX|TIGER|KBSTAR|KOSEF|ARIRANG|HANARO|TIMEFOLIO|\bACE\b|\bRISE\b|\bPLUS\b|\bSOL\b|상장지수/i;

/** 한국 종목은 '005930'·'005930.KS'처럼 표기가 섞여 저장돼 있어 같은 종목의 이름표를 모두 찾아본다. */
function catalogName(symbol: string): string | undefined {
  const normalized = symbol.trim().toUpperCase();
  if (STOCK_KR[normalized]) return STOCK_KR[normalized];
  const code = normalized.match(/^(\d{6})(?:\.(?:KS|KQ))?$/)?.[1];
  return code ? STOCK_KR[`${code}.KS`] ?? STOCK_KR[`${code}.KQ`] ?? STOCK_KR[code] : undefined;
}

/** 표시 이름으로만 판단한다. 놓치면 'ETF라서 다르다'는 보충 설명이 빠질 뿐 틀린 말은 생기지 않는다. */
export function looksLikeFund(symbol: string, name?: string): boolean {
  return FUND_NAME.test(name || '') || FUND_NAME.test(catalogName(symbol) || '');
}

export function computeAccountExposure(holdings: ExposureHolding[]): AccountExposure | null {
  const held = holdings.filter(holding => holding.shares === undefined || holding.shares > 0);
  if (!held.length || held.some(holding => !Number.isFinite(holding.value) || holding.value <= 0)) return null;

  // 같은 종목을 여러 계좌에 나눠 가진 경우 하나로 합쳐야 가장 큰 종목의 비중이 맞다.
  const merged = new Map<string, { symbol: string; name?: string; value: number }>();
  for (const holding of held) {
    const key = getStockIdentityKey(holding.symbol);
    const current = merged.get(key);
    if (current) current.value += holding.value;
    else merged.set(key, { symbol: holding.symbol, name: holding.name, value: holding.value });
  }
  const rows = [...merged.values()];
  const totalKrw = rows.reduce((sum, row) => sum + row.value, 0);
  if (!Number.isFinite(totalKrw) || totalKrw <= 0) return null;

  const top = rows.reduce((max, row) => (row.value > max.value ? row : max));
  const usdValueKrw = rows.filter(row => getStockCurrency(row.symbol) === 'USD').reduce((sum, row) => sum + row.value, 0);
  const topName = catalogName(top.symbol) || top.name || top.symbol;
  return {
    holdingCount: rows.length,
    totalKrw,
    top: { symbol: top.symbol, name: topName, weightPct: top.value / totalKrw * 100, isFund: looksLikeFund(top.symbol, top.name) },
    usd: { pct: usdValueKrw / totalKrw * 100, valueKrw: usdValueKrw },
  };
}

const whole = (pct: number) => Math.round(pct);
/** '약'을 붙이는 금액은 원 단위까지 보이지 않게 반올림한다: 52,594 → 52,600 / 1,234 → 1,230 */
const roughWon = (won: number) => {
  const step = won >= 10_000 ? 100 : won >= 1_000 ? 10 : 1;
  return Math.round(won / step) * step;
};
/** 4.06 → "4.1", 10 → "10" */
const oneDecimal = (value: number) => (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '');

/** 홈 한 줄 값: "S&P500ETF 41%" */
export function exposureHeadline(exposure: AccountExposure): string {
  return `${exposure.top.name} ${whole(exposure.top.weightPct)}%`;
}

/** 홈 한 줄 아래 설명. 종목 이름은 바로 위 값에 있으므로 조사 붙일 이름을 다시 쓰지 않는다. */
export function exposureTakeaway(exposure: AccountExposure): string {
  const dollar = exposure.usd.pct >= 20
    ? ` 달러 자산이 ${whole(exposure.usd.pct)}%라 환율에도 함께 움직여요.`
    : '';
  if (exposure.holdingCount === 1) return `한 종목만 담고 있어서 이 종목의 움직임이 곧 계좌의 움직임이에요.${dollar}`;
  return `가장 큰 종목이 10% 움직이면 계좌 전체는 약 ${oneDecimal(exposure.top.weightPct / 10)}% 움직여요.${dollar}`;
}

export interface ExposureFact { title: string; value: string; description: string }

/** 상세 화면(내 투자 구성 살펴보기)의 두 항목: 가장 큰 종목, 달러 자산. */
export function exposureFacts(exposure: AccountExposure): ExposureFact[] {
  const weight = whole(exposure.top.weightPct);
  const move = oneDecimal(exposure.top.weightPct / 10);
  const single = exposure.holdingCount === 1;
  const topDescription = [
    single
      ? '한 종목만 담고 있어서 이 종목의 움직임이 곧 계좌의 움직임이에요.'
      : `이 종목이 10% 움직이면 계좌 전체는 약 ${move}% 움직여요.`,
    exposure.top.isFund
      ? `여러 종목을 담은 ETF라 한 회사에 ${weight}%를 둔 것과는 달라요. ETF 안에 담긴 종목까지 나눠 본 비중은 아니에요.`
      : '',
  ].filter(Boolean).join(' ');

  const usdPct = whole(exposure.usd.pct);
  const dollar: ExposureFact = exposure.usd.valueKrw > 0
    ? {
      title: '달러 자산',
      value: `${usdPct}%`,
      description: `미국 주식처럼 달러로 거래되는 자산이에요. 환율이 1% 오르면 원화 평가액이 약 ${formatKrwUnits(roughWon(exposure.usd.valueKrw / 100))} 늘고, 1% 내리면 그만큼 줄어요. 주가는 그대로라고 보고 계산했어요.`,
    }
    : {
      title: '달러 자산',
      value: '없어요',
      description: '모두 원화로 거래되는 자산이에요. 환율이 바뀌어도 평가액이 바로 달라지지는 않아요.',
    };

  return [
    { title: '가장 큰 종목', value: `${exposure.top.name} ${weight}%`, description: topDescription },
    dollar,
  ];
}

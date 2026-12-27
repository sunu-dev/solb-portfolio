/**
 * 새해 첫 장(/new-year)의 가래떡. 떡 한 줄이 계좌 하나이고, 조각의 길이가 그 종목이 차지하는 몫이다.
 * 몫을 나누는 계산과 그림 위의 자리만 있다. 화면(RiceCake)과 그림으로 남기기(picture)가 함께 쓴다.
 */
export interface Piece { symbol: string; name: string; /** 몫(%). 모두 더하면 100이다. */ pct: number; /** RICE의 자리. -1이면 흰떡. */ rice: number }

/** 종목이 넷보다 많은 계좌에서, 가장 긴 셋을 뺀 나머지를 모은 조각. 종목 코드는 대문자라 겹치지 않는다. */
export const REST = 'rest';
export const MAX_PIECES = 4;
/** 칼이 움직이는 한 칸(%). */
export const STEP = 5;

/** 색을 잘 구분하지 못하는 사람도 네 색을 모두 가려낼 수 있는지 재어 고른 값. */
export const RICE = [
  { name: '쑥떡', body: '#8DB067', face: '#BCD29F' },
  { name: '치자떡', body: '#F7D66E', face: '#FCEBB4' },
  { name: '고구마떡', body: '#9B7EC7', face: '#C6B4E0' },
  { name: '흑임자떡', body: '#6B6660', face: '#A49E96' },
] as const;
export const PLAIN = { name: '흰떡', body: '#FBF7EC', face: '#FFFFFF' } as const;
export const riceOf = ({ rice }: Pick<Piece, 'rice'>): { name: string; body: string; face: string } => RICE[rice] ?? PLAIN;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** 가장 긴 종목 조각. 길이가 같으면 앞의 것. 나머지를 모은 조각은 한 종목이 아니라서 보지 않는다. */
export function longest<T extends Pick<Piece, 'symbol' | 'pct'>>(pieces: readonly T[]): T | null {
  return pieces.filter(piece => piece.symbol !== REST).reduce<T | null>((best, piece) => !best || piece.pct > best.pct ? piece : best, null);
}

/** 종목을 고르면 가장 긴 조각이 반으로 나뉜다. 다시 고르면 빠지고, 그 몫은 바로 옆 조각에 붙는다. */
export function togglePiece(pieces: readonly Piece[], stock: Pick<Piece, 'symbol' | 'name'>): Piece[] {
  const at = pieces.findIndex(piece => piece.symbol === stock.symbol);
  if (at >= 0) {
    const heir = at ? at - 1 : 1, gone = pieces[at];
    return pieces.map((piece, i) => i === heir ? { ...piece, pct: piece.pct + gone.pct } : piece).filter((_, i) => i !== at);
  }
  if (pieces.length >= MAX_PIECES) return [...pieces];
  const rice = RICE.findIndex((_, i) => !pieces.some(piece => piece.rice === i));
  const added = { symbol: stock.symbol, name: stock.name, rice };
  const from = pieces.reduce((best, piece, i) => piece.pct > (pieces[best]?.pct ?? -1) ? i : best, 0);
  if (!pieces.length) return [{ ...added, pct: 100 }];
  const half = Math.round(pieces[from].pct / 2 / STEP) * STEP;
  return pieces.flatMap((piece, i) => i === from ? [{ ...piece, pct: half }, { ...added, pct: piece.pct - half }] : [piece]);
}

/** knife번째 칼을 앞에서부터 at%인 자리로 옮긴다. 칼 양옆의 두 조각만 바뀌고, 한 조각은 5%보다 짧아지지 않는다. */
export function cutAt(pieces: readonly Piece[], knife: number, at: number): Piece[] {
  const left = pieces[knife], right = pieces[knife + 1];
  if (!left || !right) return [...pieces];
  const before = pieces.slice(0, knife).reduce((sum, piece) => sum + piece.pct, 0), both = left.pct + right.pct;
  const least = Math.min(STEP, Math.floor(both / 2)), pct = clamp(Math.round((at - before) / STEP) * STEP, least, both - least);
  return pieces.map((piece, i) => i === knife ? { ...piece, pct } : i === knife + 1 ? { ...piece, pct: both - pct } : piece);
}
/** 칼이 지금 놓인 자리(앞에서부터 %). */
export const knifeAt = (pieces: readonly Pick<Piece, 'pct'>[], knife: number) => pieces.slice(0, knife + 1).reduce((sum, piece) => sum + piece.pct, 0);

/**
 * 계좌에 담긴 금액으로 떡을 썬다. 넷까지는 그대로, 더 많으면 가장 긴 셋과 나머지.
 * 몫은 정수로 적고 모두 더하면 100이 되게 맞춘다(소수점이 큰 조각부터 1씩 나눠 준다). 1%가 안 되는 조각도 1%로 보인다.
 */
export function sliceAccount(holdings: readonly { symbol: string; name: string; value: number }[]): Piece[] {
  const sorted = holdings.filter(holding => Number.isFinite(holding.value) && holding.value > 0).sort((a, b) => b.value - a.value);
  const total = sorted.reduce((sum, holding) => sum + holding.value, 0);
  if (!total) return [];
  const kept = sorted.length > MAX_PIECES ? sorted.slice(0, MAX_PIECES - 1) : sorted, others = sorted.slice(kept.length);
  const parts = kept.map(({ symbol, name, value }, rice) => ({ symbol, name, rice, value }));
  if (others.length) parts.push({ symbol: REST, name: `나머지 ${others.length}종목`, rice: -1, value: others.reduce((sum, holding) => sum + holding.value, 0) });
  const exact = parts.map(part => part.value / total * 100), whole = exact.map(share => Math.max(1, Math.floor(share)));
  const byFraction = exact.map((share, i) => ({ i, left: share - whole[i] })).sort((a, b) => b.left - a.left);
  for (let spare = 100 - whole.reduce((a, b) => a + b, 0), turn = 0; spare > 0; spare--, turn++) whole[byFraction[turn % byFraction.length].i]++;
  // 1%로 올려 준 조각들 때문에 100을 넘으면 가장 긴 조각에서 뺀다.
  for (let over = whole.reduce((a, b) => a + b, 0) - 100; over > 0; over--) whole[whole.indexOf(Math.max(...whole))]--;
  return parts.map(({ symbol, name, rice }, i) => ({ symbol, name, rice, pct: whole[i] }));
}

/** 그림의 치수(px). 떡은 도마 위에 누워 있고 오른쪽 끝에 자른 면이 보인다. */
export const CAKE = { height: 140, middle: 84, ry: 24, rx: 8, gap: 12, pad: 20 } as const;
export type Placed<T> = T & { x0: number; x1: number };

/** 조각을 왼쪽부터 사이(gap)를 두고 늘어놓는다. use는 사이를 뺀 떡의 길이다. */
export function layRow<T extends { pct: number; grow?: number }>(pieces: readonly T[], left: number, use: number, gap: number): Placed<T>[] {
  let x = left;
  return pieces.map(piece => { const x0 = x, x1 = x0 + use * piece.pct / 100 * (piece.grow ?? 1); x = x1 + gap; return { ...piece, x0, x1 }; });
}
/** 조각마다 그릴 자리. 가장 긴 조각이 10% 늘어나도 도마 밖으로 나가지 않게 그만큼 비워 둔다. */
export function layCake<T extends { pct: number; grow?: number }>(width: number, pieces: readonly T[]): { left: number; use: number; at: Placed<T>[] } {
  const { pad, rx, gap } = CAKE, left = pad + rx;
  const use = Math.max(0, (width - left - pad - rx) / 1.1 - gap * Math.max(0, pieces.length - 1));
  return { left, use, at: layRow(pieces, left, use, gap) };
}
/** 도마 위의 가로 자리(px)를 knife번째 칼의 자리(%)로 바꾼다. 칼은 조각의 자른 면보다 10px 오른쪽에 서 있다. */
export function pctAt(x: number, width: number, count: number, knife: number): number {
  const { left, use } = layCake(width, Array.from({ length: count }, () => ({ pct: 0 })));
  return use ? (x - 10 - left - CAKE.gap * knife) / use * 100 : 0;
}

/** 떡 한 조각의 겉 모양. */
export const slicePath = (x0: number, x1: number, cy: number, rx: number, ry: number) =>
  `M${x0} ${cy - ry}H${x1}A${rx} ${ry} 0 0 1 ${x1} ${cy + ry}H${x0}A${rx} ${ry} 0 0 1 ${x0} ${cy - ry}Z`;

/** 이름표를 조각 가운데에 두되 겹치면 옆으로 민다. 폭(width)을 넘지 않는다. */
export function placeNames(width: number, at: readonly { x0: number; x1: number }[], widths: readonly number[]): number[] {
  const GAP = 10, xs = at.map(({ x0, x1 }, i) => clamp((x0 + x1) / 2 - widths[i] / 2, 0, Math.max(0, width - widths[i])));
  for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i], xs[i - 1] + widths[i - 1] + GAP);
  let limit = width;
  for (let i = xs.length - 1; i >= 0; i--) { xs[i] = Math.max(0, Math.min(xs[i], limit - widths[i])); limit = xs[i] - GAP; }
  return xs;
}

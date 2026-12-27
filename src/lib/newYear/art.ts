import { stampDate } from './copy';

/** 손으로 친 동그라미 세 가지. 날짜마다 하나를 골라, 다시 그려도 모양이 바뀌지 않는다. viewBox는 '2 0 44 50'. */
const LOOPS = ['M31 6C18 1 5 9 5 25s12 21 25 19 17-15 13-26S24 2 11 11', 'M16 7C6 13 2 28 11 38s26 8 32-5-1-26-16-27S9 13 7 22', 'M37 12C28 2 10 5 6 19s4 25 19 26 22-13 18-24S26 4 17 7'];
export const loopOf = (day: string) => LOOPS[Number(day.slice(-2)) % LOOPS.length];

/** 칼(44×132). 위의 화살표는 좌우로 끌 수 있다는 표시라 따로 둔다. */
export const KNIFE = { left: 'M9 15l-5 5 5 5', right: 'M35 15l5 5-5 5', blade: 'M19 38h6v64l-3 9-3-9z', rivets: 'M22 13v.1M22 27v.1' } as const;

/**
 * 도장(124×124). 화면과 그림으로 남기기가 같은 그림을 쓰려고 SVG 글로 만든다. 잉크가 번진 테두리는 필터로 흩뜨린다.
 * 넣는 값은 우리가 만든 날짜와 색뿐이다.
 */
export function stampMarkup(day: string, color: string): string {
  const date = stampDate(day), size = date.length > 11 ? 12 : 15;
  return `<filter id="joobi-ink" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.9"/></filter>`
    + `<g transform="rotate(-9 62 62)"><g filter="url(#joobi-ink)" fill="none" stroke="${color}"><circle cx="62" cy="62" r="54" stroke-width="4.6"/><circle cx="62" cy="62" r="46.5" stroke-width="1.6"/>`
    + `<path d="M40 68L52.5 51L64 58L82 34" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="82" cy="34" r="5" fill="${color}" stroke="none"/>`
    + `<text x="62" y="${size === 12 ? 87 : 89}" text-anchor="middle" font-family="'Pretendard Variable',Pretendard,-apple-system,'Apple SD Gothic Neo',sans-serif" font-size="${size}" font-weight="700" fill="${color}" stroke="none">${date}</text></g></g>`;
}

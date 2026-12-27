import type { CSSProperties } from 'react';
import { layRow, riceOf, slicePath } from '@/lib/newYear/cake';
import type { ShareCell, ShareImage } from '@/lib/shareImage';

/**
 * 링크를 보냈을 때 보이는 그림. 대화창에서는 폭 300 안팎으로 줄어 보여서 글자를 크게, 내용은 적게 넣는다.
 * next/og가 그리므로 flex와 인라인 스타일만 쓴다(CSS 변수·grid 없음). 색은 globals.css의 밝은 화면 값과 같다.
 */
export const SHARE_CARD = { width: 1200, height: 630 };
const INK = '#191F28', BODY = '#4E5968', PAPER = '#FFF8E7', CARD = '#FFFFFF', MARKER = '#F4CD58', BRAND = '#EF4658';
const SIDE = 72, GAP = 14, INNER = SHARE_CARD.width - SIDE * 2;

/** 한 줄에 들어가는 가장 큰 글자 크기. 한글은 거의 정사각형, 영문과 기호는 그 7할로 센다. */
export function fitSize(text: string, width: number, max: number): number {
  const ems = [...text].reduce((sum, letter) => sum + (/[가-힣]/.test(letter) ? .9 : letter === ' ' ? .3 : .68), 0);
  return Math.min(max, Math.floor(width / ems));
}

function Lockup() {
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <svg width="58" height="58" viewBox="0 0 40 40" fill="none">
        <path d="M7 31 L15 20 L22 24 L33 10" stroke={BRAND} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="33" cy="10" r="3.2" fill={BRAND} />
      </svg>
      <div style={{ marginLeft: 8, fontFamily: 'Joobi Title', fontSize: 50, lineHeight: 1 }}>주비</div>
    </div>
  );
}

function Title({ children }: { children: string }) {
  return <div style={{ fontSize: fitSize(children, INNER, 76), lineHeight: 1.2, letterSpacing: '-0.03em' }}>{children}</div>;
}

function Cell({ cell, columns, size, height }: { cell: ShareCell; columns: number; size: number; height: number }) {
  const style: CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: columns === 2 ? 'space-between' : 'center',
    width: (INNER - GAP * (columns - 1)) / columns, height, padding: columns === 2 ? '0 30px' : 0, borderRadius: 18, background: CARD,
  };
  return (
    <div style={style}>
      <div style={{ fontSize: size, letterSpacing: '-0.03em' }}>{cell.main}</div>
      {cell.sub ? <div style={{ marginLeft: 12, fontSize: size * .74, color: BODY }}>{cell.sub}</div> : null}
    </div>
  );
}

/** 썰어 둔 가래떡 한 줄. 앞 조각의 자른 면이 뒤 조각을 가리도록 오른쪽부터 그린다. */
function CakeBoard({ pieces }: { pieces: Extract<ShareImage, { kind: 'cake' }>['pieces'] }) {
  const height = 232, gap = 26, left = 52, rx = 20, ry = 62, cy = 116, use = INNER - left * 2 - gap * (pieces.length - 1);
  const slices = layRow(pieces, left, use, gap).map(piece => ({ ...riceOf(piece), x0: piece.x0, x1: piece.x1 })).reverse();
  return (
    <svg width={INNER} height={height} viewBox={`0 0 ${INNER} ${height}`} fill="none">
      <rect x="2" y="2" width={INNER - 4} height={height - 4} rx="38" fill="#EBD3AC" stroke="#D3B482" strokeWidth="4" />
      {slices.map(({ x0, x1, body, face }) => (
        <g key={x0} stroke="#2B2A26" strokeWidth="4.5" strokeLinejoin="round">
          <path d={slicePath(x0, x1, cy, rx, ry)} fill={body} />
          <path d={`M${x0 + 12} ${cy - ry * .58}H${x1 - 24}`} stroke="#FFFFFF" strokeOpacity=".5" strokeWidth="12" strokeLinecap="round" />
          <ellipse cx={x1} cy={cy} rx={rx} ry={ry} fill={face} />
        </g>
      ))}
    </svg>
  );
}

function Content({ image }: { image: ShareImage }) {
  if (image.kind === 'cake') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: INNER }}>
          <div style={{ display: 'flex', position: 'relative' }}>
            <div style={{ position: 'absolute', left: -10, right: -10, bottom: 14, height: 40, borderRadius: 10, background: MARKER }} />
            <div style={{ fontFamily: 'Joobi Title', fontSize: 104, lineHeight: 1.25, letterSpacing: '-0.03em' }}>{image.title}</div>
          </div>
          <svg width="150" height="150" viewBox="0 0 124 124" fill="none">
            <g transform="rotate(-9 62 62)" stroke="#D4304A">
              <circle cx="62" cy="62" r="54" strokeWidth="5" />
              <circle cx="62" cy="62" r="46" strokeWidth="2" />
              <path d="M34 78L51 55L66 64L90 32" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="90" cy="32" r="6.5" fill="#D4304A" stroke="none" />
            </g>
          </svg>
        </div>
        <div style={{ display: 'flex', marginTop: 34 }}><CakeBoard pieces={image.pieces} /></div>
      </div>
    );
  }
  if (image.kind === 'word') {
    const size = fitSize(image.name, INNER, 150);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', marginTop: 34 }}>
        <div style={{ display: 'flex', position: 'relative' }}>
          <div style={{ position: 'absolute', left: -10, right: -10, bottom: size * .16, height: size * .36, borderRadius: 10, background: MARKER }} />
          <div style={{ fontSize: size, lineHeight: 1.25, letterSpacing: '-0.04em' }}>{image.name}</div>
        </div>
        <div style={{ display: 'flex', marginTop: 30, width: INNER, fontSize: 64, lineHeight: 1.35, letterSpacing: '-0.03em', color: BODY, wordBreak: 'keep-all', textWrap: 'balance' }}>{image.summary}</div>
      </div>
    );
  }
  if (image.kind === 'question') {
    const size = fitSize(image.question, INNER, 128);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
        <div style={{ fontSize: 44, letterSpacing: '-0.03em' }}>{image.title}</div>
        <div style={{ marginTop: 44, fontSize: fitSize(image.facts, INNER, 60), letterSpacing: '-0.03em', color: BODY }}>{image.facts}</div>
        <div style={{ display: 'flex', position: 'relative', marginTop: 14 }}>
          <div style={{ position: 'absolute', left: -10, right: -10, bottom: size * .16, height: size * .36, borderRadius: 10, background: MARKER }} />
          <div style={{ fontSize: size, lineHeight: 1.25, letterSpacing: '-0.04em' }}>{image.question}</div>
        </div>
      </div>
    );
  }
  if (image.kind === 'times') {
    const tall = image.rows.length < 3;
    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <Title>{image.title}</Title>
        {image.rows.map(row => (
          <div key={row.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: tall ? 124 : 92, marginTop: 18, padding: '0 34px', borderRadius: 18, background: CARD }}>
            <div style={{ fontSize: 38, color: BODY, letterSpacing: '-0.03em' }}>{row.label}</div>
            <div style={{ fontSize: tall ? 52 : 46, letterSpacing: '-0.03em' }}>{row.time}</div>
          </div>
        ))}
      </div>
    );
  }
  const lines = Math.ceil(image.cells.length / image.columns), height = Math.min(128, Math.floor((326 - GAP * (lines - 1)) / lines));
  const size = Math.min(image.columns === 4 ? 44 : 50, Math.floor(height * .56));
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <Title>{image.title}</Title>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: GAP, marginTop: 22 }}>
        {image.cells.map(cell => <Cell key={cell.main} cell={cell} columns={image.columns} size={size} height={height} />)}
      </div>
    </div>
  );
}

export default function ShareCard({ image }: { image: ShareImage }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: '100%', height: '100%', padding: `50px ${SIDE}px 44px`, background: PAPER, color: INK, fontFamily: 'Joobi Share Sans' }}>
      <Content image={image} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Lockup />
        <div style={{ fontSize: 34, color: BODY, letterSpacing: '-0.03em' }}>{image.kind === 'word' ? '주식 용어 쉬운 뜻풀이' : image.note}</div>
      </div>
    </div>
  );
}

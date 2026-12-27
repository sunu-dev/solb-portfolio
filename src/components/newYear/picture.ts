import { loopOf, stampMarkup } from '@/lib/newYear/art';
import { layRow, riceOf, slicePath, type Piece } from '@/lib/newYear/cake';
import { NEW_YEAR_TITLE } from '@/lib/newYear/copy';
import { dayText, type NewYearDay } from '@/lib/newYear/days';
import { writtenReasons, type NewYearPage } from '@/lib/newYear/store';
import { dayOf } from '@/utils/kstDate';

/**
 * 새해 첫 장을 한 장의 그림(4:5, 1080×1350)으로 그린다. 브라우저 안에서만 그리고 어디에도 보내지 않는다.
 * 치수는 360×450으로 적고 세 배로 키운다. 화면이 어두워도 그림은 늘 밝은 색이다.
 */
const WIDTH = 360, HEIGHT = 450, SCALE = 3, SIDE = 18, TOP = 22, FLOOR = HEIGHT - 16;
const FIELD = '#DCE7CC', TEXT = '#191F28', INK = '#2B2A26', HAND = '#26324F', PEN = '#D4304A', TAG = '#6B4E0C', ADDRESS = '#55634A';

export interface PictureView { page: NewYearPage; days: readonly NewYearDay[]; /** 종목 이름을 떡 이름으로 바꾼다. */ hideNames: boolean }

const shownName = (piece: Piece, hideNames: boolean) => hideNames ? riceOf(piece).name : piece.name;
/** 그림에 넣을 이유 한 줄. 적은 것 가운데 가장 긴 조각의 것이다. 이름을 가리면 글 속의 이름도 가린다. */
export function pictureNote(page: NewYearPage, hideNames: boolean): string {
  const text = writtenReasons(page)[0]?.text ?? '';
  return hideNames ? page.pieces.reduce((note, { name }) => note.replaceAll(name, '○○'), text) : text;
}
/** 그림을 볼 수 없는 사람에게 읽어 줄 글. */
export function pictureText({ page, days, hideNames }: PictureView): string {
  const note = pictureNote(page, hideNames), marks = [...page.marks].sort().map(date => { const { month, day } = dayOf(date), event = days.find(item => item.date === date); return `${month}월 ${day}일${event ? ` ${dayText(event).name}` : ''}`; });
  return [`${NEW_YEAR_TITLE} 그림`, page.pieces.map(piece => `${shownName(piece, hideNames)} ${piece.pct}%`).join(', '), note, marks.length ? `동그라미 친 날: ${marks.join(', ')}` : ''].filter(Boolean).join('. ');
}

type Measure = (text: string) => number;
/** 띄어쓰기에서 줄을 바꾼다. 한 낱말이 한 줄보다 길 때만 글자 사이에서 끊는다. */
function wrap(text: string, width: number, measure: Measure): string[] {
  return text.split(/\n+/).flatMap(part => {
    const lines: string[] = [];
    let line = '';
    for (let word of part.split(/\s+/).filter(Boolean)) {
      if (line && measure(`${line} ${word}`) <= width) { line += ` ${word}`; continue; }
      if (line) lines.push(line);
      while (measure(word) > width && [...word].length > 1) {
        const letters = [...word];
        let count = letters.length;
        while (count > 1 && measure(letters.slice(0, count).join('')) > width) count--;
        lines.push(letters.slice(0, count).join(''));
        word = letters.slice(count).join('');
      }
      line = word;
    }
    return line ? [...lines, line] : lines;
  });
}
/** 줄 수를 늘리지 않으면서 줄 길이를 고르게 맞춘다. */
export function balance(text: string, width: number, measure: Measure): string[] {
  const best = wrap(text, width, measure);
  let low = width / 2, high = width;
  for (let i = 0; i < 7; i++) { const middle = (low + high) / 2; if (wrap(text, middle, measure).length > best.length) low = middle; else high = middle; }
  return wrap(text, high, measure);
}
const NOTE_SIZES = [27, 23, 20, 17.5];
/** 빈자리에 다 들어가는 가장 큰 글씨를 고른다. 가장 작은 글씨로도 넘치면 뒤를 줄인다. */
export function fitNote(text: string, width: number, height: number, measureAt: (size: number) => Measure): { size: number; lead: number; lines: string[] } {
  for (const size of NOTE_SIZES) {
    const lead = Math.round(size * 1.34), lines = balance(text, width, measureAt(size));
    if (lines.length * lead <= height) return { size, lead, lines };
  }
  const size = NOTE_SIZES[NOTE_SIZES.length - 1], lead = Math.round(size * 1.34), lines = wrap(text, width, measureAt(size)).slice(0, Math.max(1, Math.floor(height / lead)));
  lines[lines.length - 1] = `${lines[lines.length - 1].replace(/.{1,2}$/u, '')}…`;
  return { size, lead, lines };
}

const loadStamp = (day: string) => new Promise<HTMLImageElement | null>(resolve => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="352" height="352" viewBox="0 0 124 124">${stampMarkup(day, PEN)}</svg>`)}`;
});

export async function drawPicture(view: PictureView): Promise<Blob | null> {
  const { page, days, hideNames } = view, note = pictureNote(page, hideNames), heading = document.querySelector('h1');
  const titleFace = getComputedStyle(heading ?? document.body).fontFamily, face = getComputedStyle(document.body).fontFamily, handFace = `"Joobi Hand", ${face}`;
  const labels = page.pieces.map(piece => ({ piece, text: `${shownName(piece, hideNames)} ${piece.pct}%` }));
  const marks = [...page.marks].sort().map(date => { const { month, day } = dayOf(date), event = days.find(item => item.date === date); return { date, text: `${month}/${day}`, tag: event ? dayText(event).tag : '' }; });
  const plain = [...labels.map(label => label.text), ...marks.map(mark => mark.text + mark.tag), 'joobi.kr'].join('');
  const [stamp] = await Promise.all([
    page.stamped ? loadStamp(page.stamped) : null,
    ...[[`700 25px ${titleFace}`, NEW_YEAR_TITLE], [`700 16px ${face}`, plain], [`600 13px ${face}`, plain], ...(note ? [[`400 27px ${handFace}`, note]] : [])].map(([font, text]) => document.fonts?.load(font, text).catch(() => [])),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE; canvas.height = HEIGHT * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const spaced = (value: string) => { if ('letterSpacing' in ctx) ctx.letterSpacing = value; };
  const write = (text: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(text, x, y); };
  const width = (text: string, font: string) => { ctx.font = font; return ctx.measureText(text).width; };

  ctx.fillStyle = FIELD; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  // 제목과 형광펜
  const titleFont = `700 25px ${titleFace}`;
  spaced('-0.5px');
  ctx.fillStyle = 'rgba(244,205,88,.75)'; ctx.fillRect(SIDE, TOP + 20, width(NEW_YEAR_TITLE, titleFont) + 6, 10);
  write(NEW_YEAR_TITLE, SIDE + 3, TOP + 25, titleFont, TEXT);
  spaced('0px');
  write('joobi.kr', WIDTH - SIDE, TOP + 24, `600 12px ${face}`, ADDRESS, 'right');

  // 종목 이름 줄을 먼저 나눠 높이를 안다.
  const labelFont = `700 14.5px ${face}`, rows: { x: number; row: number }[] = [];
  let x = SIDE, row = 0;
  spaced('-0.4px');
  for (const label of labels) {
    const wide = 17 + width(label.text, labelFont);
    if (x > SIDE && x + wide > WIDTH - SIDE) { x = SIDE; row++; }
    rows.push({ x, row }); x += wide + 11;
  }
  const plank = 84, listHeight = labels.length ? 10 + (row + 1) * 24 : 0, lowTop = FLOOR - (stamp ? 88 : marks.length ? 62 : 0);
  // 적은 글이 없으면 떡을 빈자리 가운데로 내려 위아래 여백을 맞춘다.
  const first = TOP + 48, spare = lowTop - (first + plank + listHeight), cakeTop = note ? first : first + Math.max(0, spare) / 2 - 6;

  ctx.fillStyle = '#EBD3AC'; ctx.strokeStyle = '#D3B482'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(SIDE + .75, cakeTop + .75, WIDTH - SIDE * 2 - 1.5, plank - 1.5, 14); ctx.fill(); ctx.stroke();
  const pieces: Pick<Piece, 'pct' | 'rice'>[] = page.pieces.length ? page.pieces : [{ pct: 100, rice: -1 }], cy = cakeTop + plank / 2, ry = 20, rx = 6.5, use = WIDTH - SIDE * 2 - 38 - 10 * (pieces.length - 1);
  for (const { x0, x1, rice } of layRow(pieces, SIDE + 20, use, 10).reverse()) {
    const { body, face: cut } = riceOf({ rice });
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6;
    const shape = new Path2D(slicePath(x0, x1, cy, rx, ry));
    ctx.fillStyle = body; ctx.fill(shape); ctx.stroke(shape);
    if (x1 - x0 > 14) { ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = ry * .2; ctx.beginPath(); ctx.moveTo(x0 + 3, cy - ry * .58); ctx.lineTo(x1 - 7, cy - ry * .58); ctx.stroke(); }
    ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.fillStyle = cut;
    ctx.beginPath(); ctx.ellipse(x1, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  const listTop = cakeTop + plank + 10;
  labels.forEach(({ piece, text }, i) => {
    const y = listTop + rows[i].row * 24 + 16;
    ctx.beginPath(); ctx.arc(rows[i].x + 6.2, y - 5, 5.4, 0, Math.PI * 2); ctx.fillStyle = riceOf(piece).body; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.3; ctx.stroke();
    write(text, rows[i].x + 17, y, labelFont, TEXT);
  });
  spaced('0px');

  if (note) {
    const top = listTop + (labels.length ? listHeight - 10 : 0), room = lowTop - top;
    const { size, lead, lines } = fitNote(note, WIDTH - SIDE * 2 - 4, room - 14, at => text => width(text, `400 ${at}px ${handFace}`));
    const start = top + (room - lines.length * lead) / 2;
    lines.forEach((line, i) => write(line, SIDE + 2, start + i * lead + lead * .5 + size * .34, `400 ${size}px ${handFace}`, HAND));
  }

  marks.forEach(({ date, text, tag }, i) => {
    const left = SIDE - 2 + i * 62, top = FLOOR - 64;
    ctx.save(); ctx.translate(left, top); ctx.scale(58 / 44, 62 / 50); ctx.translate(-2, 0);
    ctx.strokeStyle = PEN; ctx.lineWidth = 2; ctx.stroke(new Path2D(loopOf(date))); ctx.restore();
    write(text, left + 29, top + (tag ? 29 : 37), `700 16px ${face}`, TEXT, 'center');
    if (tag) write(tag, left + 29, top + 47, `600 13px ${face}`, TAG, 'center');
  });
  if (stamp) ctx.drawImage(stamp, WIDTH - SIDE - 86, FLOOR - 88, 88, 88);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
}

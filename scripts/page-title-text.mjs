// Page titles are drawn with a small Sunflower Bold subset (the same face as the 주비 logo).
// This module finds every text those titles can show, so the subset script and its test
// read the same list. A title that is computed from data must name where that data lives,
// otherwise collection fails instead of silently missing glyphs.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const TITLE_FONT = {
  source: 'https://github.com/google/fonts/raw/main/ofl/sunflower/Sunflower-Bold.ttf',
  sha256: '6b033627817f6619433afe82028013dc45a78ff82406b1dbe5b16e1bbc370e0a',
  output: 'public/fonts/brand/joobi-title-sunflower-bold.woff',
  // Digits, Latin letters and the ASCII punctuation Sunflower draws (it has no backtick, middle dot or ellipsis),
  // so short English or numbers in a title stay in one face.
  always: ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_abcdefghijklmnopqrstuvwxyz{|}~',
};

const SHARED_ROLE = 'className={appUI.pageTitle}';

/** Titles styled by their own module; each marker must match exactly once. */
export const TITLE_MARKERS = [
  { file: 'src/components/portfolio/Dashboard.tsx', marker: '<h2 className={styles.title}>' },
  { file: 'src/components/portfolio/PortfolioEmptyState.tsx', marker: '<div><h1>',
    dynamic: /^(onReport|title)$/, data: [{ file: 'src/components/portfolio/PortfolioSection.tsx', pattern: /<PortfolioEmptyState\s+title=\{([^\n]+)\}\n/g }] },
  { file: 'src/components/insights/InsightsSection.tsx', marker: '<h1>' },
  { file: 'src/components/news/NewsSection.tsx', marker: '<h1 id="news-title">' },
  { file: 'src/components/analysis/AnalysisSection.tsx', marker: '<h1 ref={heading} tabIndex={-1}>',
    dynamic: /^(selected|category)\?\.title$/, data: [{ file: 'src/components/analysis/AnalysisSection.tsx', pattern: /\btitle: '([^']+)'/g }] },
  { file: 'src/components/common/SettingsPanel.tsx', marker: '<h2 className={styles.title}>' },
  { file: 'src/components/auth/InviteGate.tsx', marker: '<h1 id="invite-title">' },
  { file: 'src/components/admin/AdminDoor.tsx', marker: '<h1 id="admin-door-title" className={ui.pageTitle}>',
    dynamic: /^title$/, data: [
      { file: 'src/app/admin/layout.tsx', pattern: /<AdminDoor title="([^"]+)"/g },
      { file: 'src/components/admin/AdminMfa.tsx', pattern: /<AdminDoor title="([^"]+)"/g },
    ] },
  // '새'와 '첫'은 글꼴 파일을 만들 때 원본이 없어 같은 글꼴의 획으로 이어 붙였다(scripts/compose-title-glyphs.py). 원본으로 다시 만들면 원래 글자로 바뀐다.
  { file: 'src/components/newYear/Diary.tsx', marker: '<h1 className={styles.title}>',
    dynamic: /^NEW_YEAR_TITLE$/, data: [{ file: 'src/lib/newYear/copy.ts', pattern: /NEW_YEAR_TITLE = '([^']+)'/g }] },
];

const literal = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g;
const literalsIn = text => [...text.matchAll(literal)].map(match => match[1] ?? match[2]).filter(Boolean);

function tsxFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'brand-preview' ? [] : tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

/** Text inside a title element: plain JSX text plus string literals in `{...}`. */
export function readTitleText(source, start, where, dynamic) {
  const open = source.indexOf('>', start);
  const close = source.indexOf('</h', open);
  if (open < 0 || close < 0) throw new Error(`${where}: title element is not closed`);
  const inner = source.slice(open + 1, close);
  const texts = [];
  const plain = inner.replace(/\{([^{}]*)\}/g, (_, expression) => {
    texts.push(...literalsIn(expression));
    for (const part of expression.replace(literal, ' ').split(/\|\||&&|\?(?!\.)|[:()\s]+/).filter(Boolean)) {
      if (!dynamic?.test(part)) throw new Error(`${where}: title shows "${part}" without naming where its text comes from`);
    }
    return ' ';
  });
  texts.push(...plain.split(/\s{2,}|\n/).map(text => text.trim()).filter(Boolean));
  return texts;
}

export function collectPageTitles(root = process.cwd()) {
  const titles = new Set();
  const where = file => relative(root, file).split(sep).join('/');
  for (const file of tsxFiles(join(root, 'src'))) {
    const source = readFileSync(file, 'utf8');
    for (let at = source.indexOf(SHARED_ROLE); at >= 0; at = source.indexOf(SHARED_ROLE, at + 1)) {
      readTitleText(source, at, where(file)).forEach(text => titles.add(text));
    }
  }
  for (const { file, marker, dynamic, data = [] } of TITLE_MARKERS) {
    const source = readFileSync(join(root, file), 'utf8');
    const at = source.indexOf(marker);
    if (at < 0 || source.indexOf(marker, at + 1) >= 0) throw new Error(`${file}: expected the title marker ${marker} exactly once`);
    readTitleText(source, at + marker.length - 1, file, dynamic).forEach(text => titles.add(text));
    for (const { file: dataFile, pattern } of data) {
      // A pattern captures either the text itself or an expression holding string literals.
      const found = [...readFileSync(join(root, dataFile), 'utf8').matchAll(pattern)]
        .flatMap(match => literalsIn(match[1]).length ? literalsIn(match[1]) : [match[1]]);
      if (!found.length) throw new Error(`${dataFile}: no title text found for ${file}`);
      found.forEach(text => titles.add(text));
    }
  }
  return [...titles].sort();
}

export function pageTitleCharacters(root = process.cwd()) {
  return [...new Set([...collectPageTitles(root).join(''), ...TITLE_FONT.always])].sort().join('');
}

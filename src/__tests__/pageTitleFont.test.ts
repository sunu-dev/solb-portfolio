import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TITLE_FONT, collectPageTitles, pageTitleCharacters, readTitleText } from '../../scripts/page-title-text.mjs';
import { woffCharacters } from './woffCharacters';

const CSS_ROLES = [
  'src/components/ui/AppUI.module.css', 'src/components/portfolio/Dashboard.module.css', 'src/components/portfolio/PortfolioEmptyState.module.css',
  'src/components/insights/ReportOverview.module.css', 'src/components/common/SettingsPanel.module.css', 'src/components/auth/InviteGate.module.css',
  'src/components/news/NewsSection.module.css', 'src/components/analysis/AnalysisSection.module.css', 'src/components/newYear/diary.module.css',
];

describe('page title face', () => {
  it('finds the titles of every main screen, including titles picked from data', () => {
    const titles = collectPageTitles();
    for (const title of ['내 투자', '주비 리포트', '분석', '소식', '설정', '내 투자 성향', '보유 종목을 추가해볼까요?', '이용약관', '개인정보처리방침', '주비 도움말']) {
      expect(titles).toContain(title);
    }
  });

  it('ships every glyph a page title can show, so no title mixes two faces', () => {
    const mapped = woffCharacters(join(process.cwd(), TITLE_FONT.output));
    const missing = [...pageTitleCharacters()].filter(character => !mapped.has(character.codePointAt(0)!));
    expect(missing, 'Run scripts/subset-title-font.mjs after changing a page title').toEqual([]);
  });

  it('refuses a title computed from data that has no declared source', () => {
    const source = '<h1 className={appUI.pageTitle}>{stockName}</h1>';
    expect(() => readTitleText(source, 0, 'fixture')).toThrow(/stockName/);
    expect(readTitleText('<h1 className={appUI.pageTitle}>{ready ? \'준비 완료!\' : label}</h1>', 0, 'fixture', /^(ready|label)$/)).toEqual(['준비 완료!']);
  });

  it('draws every page-title role with the title face, the shared scale and the highlighter stroke', () => {
    for (const file of CSS_ROLES) {
      const css = readFileSync(join(process.cwd(), file), 'utf8');
      expect(css, file).toContain('font-family:var(--font-title);font-size:var(--type-page-size);font-weight:var(--type-page-weight)');
      expect(css, file).toContain('text-decoration-line:underline;text-decoration-color:var(--title-marker);text-decoration-thickness:var(--title-marker-thickness);text-underline-offset:var(--title-marker-offset)');
    }
    const globals = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
    // The marker is a translucent tint of the brand yellow, lighter in dark mode so light text stays readable.
    expect(globals).toMatch(/--title-marker: rgba\(244, 205, 88, 0\.6\);[\s\S]*\.dark \{[\s\S]*--title-marker: rgba\(244, 205, 88, 0\.32\);/);
  });
});

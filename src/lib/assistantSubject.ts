import { followUpMarket } from './assistantFollowUp';
import { mentionedPricePeriod, questionPriceWindows } from './assistantPeriod';
import { newsCheckResearch, resolveCompanyResearch } from './assistantCompanyResearch';
import snapshot from '../../public/stock-catalog.json';
import { STOCK_KR } from '@/config/constants';
import { EXTRA_ALIASES } from '@/config/stockSearchAliases';
import { COMPANY_NEWS_ALIASES } from './companyNewsIdentity';
import type { AssistantQuestion } from './assistantQuestion';
import type { AssistantSessionReference } from './assistantSession';
import type { AssistantIndustry } from './assistantEvidence';
import { assistantIntent } from './assistantIntent';
import { continuesSectorDiscussion, isSectorOutlookText, mentionedIndustries } from './assistantSectorOutlook';

// Server-only catalog matching: no model request, portfolio access or fuzzy issuer guesses.
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const commonWords = new Set(['A', 'I', 'AI', 'IT', 'ON', 'BE', 'FOR', 'OR', 'ALL', 'ANY', 'NOW', 'NEW', 'OPEN', 'CAN', 'ARE', 'CEO', 'ETF', 'IPO']);
const catalog = new Map(snapshot.stocks.map(stock => [stock.symbol, stock]));
// Everyday Korean uses these words for a market or index, not for the company that shares the name
// ("나스닥은 23시간 거래" is the Nasdaq market, not Nasdaq, Inc.). Those companies still match by
// ticker (NDAQ, DOW) or by their full English name (2026-12-07).
const MARKET_WORDS: Record<string, string[]> = { NDAQ: ['나스닥'], DOW: ['다우'] };
const symbols = new Set([...catalog.keys(), ...Object.keys(STOCK_KR)]);
const entries = [...symbols].map(symbol => {
  const stock = catalog.get(symbol);
  const names = [...new Set([STOCK_KR[symbol], stock?.description, stock?.englishName,
    ...(EXTRA_ALIASES[symbol] ?? []), ...(COMPANY_NEWS_ALIASES[symbol] ?? [])].filter((name): name is string => !!name && name !== symbol && name.length >= 2
      && !MARKET_WORDS[symbol]?.includes(name.trim())))];
  const patterns = names.map(name => ({ needle: name.replace(/\s+/g, '').toLowerCase(), pattern: new RegExp(`(?<![가-힣A-Za-z0-9])${name.trim().split(/\s+/).map(escape).join('\\s*')}(?=$|[^가-힣A-Za-z0-9]|(?:은|는|이|가|을|를|의|에|와|과|도|만|에서|보다|처럼|이랑|랑)(?=$|[^가-힣A-Za-z0-9]))`, 'i') }));
  return { symbol, label: STOCK_KR[symbol] || stock?.description || symbol, patterns };
});
export function mentionedAssistantStocks(text: string) {
  const compact = text.replace(/\s+/g, '').toLowerCase();
  const named = entries.flatMap(entry => entry.patterns.flatMap(({ needle, pattern }) => compact.includes(needle)
    ? [...text.matchAll(new RegExp(pattern.source, 'gi'))].map(match => ({ symbol: entry.symbol, start: match.index, end: match.index + match[0].length })) : []));
  // "SK" inside "SK하이닉스" is part of a company name, not the US ticker SK (2026-12-09 quality run).
  const insideOtherName = (symbol: string, start: number, end: number) => named.some(hit => hit.symbol !== symbol && hit.start <= start && hit.end >= end && hit.end - hit.start > end - start);
  const tickers = new Set([...text.matchAll(/(?:\$|\b(?:NASDAQ|NYSE)\s*:\s*)?\b[A-Z][A-Z0-9.-]{0,10}\b|\b\d{6}(?:\.K[SQ])?\b/g)].map(match => {
    const token = match[0], symbol = token.replace(/^\$|^(?:NASDAQ|NYSE)\s*:\s*/, '');
    if (insideOtherName(symbol, match.index, match.index + token.length)) return '';
    return commonWords.has(symbol) && token === symbol ? '' : symbol;
  }));
  const namedSymbols = new Set(named.filter(hit => !named.some(other => other.symbol !== hit.symbol
    && other.start <= hit.start && other.end >= hit.end && other.end - other.start > hit.end - hit.start)).map(hit => hit.symbol));
  return entries.filter(entry => tickers.has(entry.symbol) || (/\.K[SQ]$/.test(entry.symbol) && tickers.has(entry.symbol.slice(0, 6))) || namedSymbols.has(entry.symbol))
    .map(({ symbol, label }) => ({ symbol, label }));
}
const wholeMarket = (text: string) => /시장\s*전체|전체\s*(?:시장|증시)|증시\s*전체|\b(?:broad market|market[- ]wide)\b/i.test(text);
const mentionedMarket = (text: string): 'kr' | 'us' | undefined => /미국(?:의)?\s*(?:시장|증시|주식|기술주|기술\s*업종|IT\s*(?:주|업종)|반도체)|미장|나스닥|(?<![가-힣])다우(?=$|\s|존스|지수|[?!.,]|(?:가|는|도|의|에서|랑|와)(?=$|[^가-힣]))|S&P\s*500|\b(?:US|U\.S\.|American)\s+(?:semiconductor|chip|tech|technology|stock)/i.test(text) ? 'us' : /한국(?:의)?\s*(?:시장|증시|주식|기술주|IT\s*(?:주|업종)|반도체)|국내\s*(?:시장|증시|주식|기술주|IT\s*(?:주|업종)|반도체)|국장|코스피|코스닥/.test(text) ? 'kr' : undefined;
export function resolveAssistantSubject(question: AssistantQuestion): { question: AssistantQuestion; candidates: { symbol: string; label: string }[] } {
  let matches = mentionedAssistantStocks(question.text);
  const countrySwitch = followUpMarket(question.text);
  const market = countrySwitch ?? mentionedMarket(question.text);
  let companyResearch = resolveCompanyResearch(question, matches);
  if (!companyResearch && /^(?:그럼|그러면|그 회사|이 회사|거기|수익|매출|비용|공모가)/.test(question.text) && !matches.length && !market && !mentionedIndustries(question.text).length) {
    const previous = question.history?.at(-1);
    if (previous) companyResearch = resolveCompanyResearch({ ...question, text: previous.question, history: [] }, mentionedAssistantStocks(previous.question));
  }
  // A heard-news question ("~하던데?") checks recent reporting about the named stock or market.
  if (!companyResearch && matches.length <= 1) {
    const subject = matches[0] && { ...matches[0], englishName: catalog.get(matches[0].symbol)?.englishName };
    companyResearch = newsCheckResearch(question.text, subject, market);
  }
  if (companyResearch) {
    const listedSymbol = symbols.has(companyResearch.id) ? companyResearch.id : undefined;
    return { question: { ...question, companyResearch, symbol: listedSymbol, market: listedSymbol ? /\.K[SQ]$/.test(listedSymbol) ? 'kr' : 'us' : undefined, sessionReference: undefined, industryFocus: undefined }, candidates: [] };
  }
  const windows = questionPriceWindows(question.text);
  const reference = (text: string): AssistantSessionReference | undefined => questionPriceWindows(text).primary?.reference ?? (mentionedPricePeriod(text) ? 'latest' : undefined);
  // Current words override prior relative choices. Earlier generated answers
  // are never date selectors; history carries only a validated relative choice,
  // not a claimed trading date, after the original question leaves the window.
  const sessionReference = windows.primary?.reference ?? (mentionedPricePeriod(question.text) ? 'latest' : undefined) ?? [...(question.history ?? [])].reverse().map(turn => reference(turn.question) ?? turn.sessionReference).find(Boolean) ?? 'latest';
  question = { ...question, sessionReference };
  const period = windows.primary?.period ?? mentionedPricePeriod(question.text) ?? question.history?.at(-1)?.period ?? question.period;
  const inheritedMarket = [...(question.history ?? [])].reverse().map(turn => turn.market ?? mentionedMarket(turn.question)).find(Boolean) ?? (question.symbol ? /\.K[SQ]$/.test(question.symbol) ? 'kr' : 'us' : question.market);
  const explicitIndustries = mentionedIndustries(question.text);
  let industryFocus: AssistantIndustry[] = [];
  const focusMarket = market ?? inheritedMarket ?? 'kr';
  if (!matches.length && !wholeMarket(question.text)) {
    industryFocus = explicitIndustries;
    if (!industryFocus.length && (countrySwitch || !market && continuesSectorDiscussion(question.text))) for (const turn of [...(question.history ?? [])].reverse()) {
      if (turn.industryFocus !== undefined) { industryFocus = turn.industryFocus; break; }
      if (wholeMarket(turn.question) || turn.symbol && turn.symbol !== 'GENERAL') break;
      industryFocus = mentionedIndustries(turn.question);
      if (industryFocus.length) break;
    }
  }
  const outlook = industryFocus.length && isSectorOutlookText(question.text);
  question = { ...question, industryFocus, ...(industryFocus.length ? { market: focusMarket } : {}),
    ...(outlook ? { sessionReference: windows.primary?.reference ?? 'latest' } : {}) };
  if (!matches.length && industryFocus.length && explicitIndustries.length) return { question: { ...question, symbol: undefined, market: focusMarket, period: period ?? (focusMarket === 'kr' ? '5d' : undefined) }, candidates: [] };
  if (!matches.length && market) return { question: { ...question, symbol: undefined, market, period }, candidates: [] };
  if (!matches.length) {
    // Follow "그럼 왜?" back to the last named subject; previous AI prose is never an identity source.
    for (const turn of [...(question.history ?? [])].reverse()) {
      if (turn.symbol && symbols.has(turn.symbol)) { matches = [{ symbol: turn.symbol, label: STOCK_KR[turn.symbol] || turn.symbol }]; break; }
      if (turn.symbol === 'GENERAL' && turn.market) {
        // 종목 화면에서 시장 이야기를 잠깐 했더라도("코스피랑 비교하면?"), 사고파는 고민은 보고 있던 종목에 대한 것이다.
        if (question.symbol && !['explain', 'trending'].includes(assistantIntent(question.text))) continue;
        return { question: { ...question, symbol: undefined, market: turn.market, period }, candidates: [] };
      }
      matches = mentionedAssistantStocks(turn.question);
      if (matches.length) break;
    }
  }
  if (matches.length > 1 && question.confirmedSymbol && matches.some(match => match.symbol === question.confirmedSymbol)) matches = matches.filter(match => match.symbol === question.confirmedSymbol);
  if (matches.length !== 1) return { question: { ...question, period,
    ...(!matches.length && question.symbol ? { market: /\.K[SQ]$/.test(question.symbol) ? 'kr' as const : 'us' as const } : {}),
  }, candidates: matches };
  const symbol = matches[0].symbol;
  return { question: { ...question, symbol, period, market: /\.K[SQ]$/.test(symbol) ? 'kr' : 'us' }, candidates: [] };
}

import { followUpMarket } from './assistantFollowUp';
import { mentionedPricePeriod, questionPriceWindows } from './assistantPeriod';
import { resolveCompanyResearch } from './assistantCompanyResearch';
import snapshot from '../../public/stock-catalog.json';
import { STOCK_KR } from '@/config/constants';
import { EXTRA_ALIASES } from '@/config/stockSearchAliases';
import { COMPANY_NEWS_ALIASES } from './companyNewsIdentity';
import type { AssistantQuestion } from './assistantQuestion';
import type { AssistantSessionReference } from './assistantSession';
import type { AssistantIndustry } from './assistantEvidence';
import { assistantIntent } from './assistantIntent';

// Server-only catalog matching: no model request, portfolio access or fuzzy issuer guesses.
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const commonWords = new Set(['A', 'I', 'AI', 'IT', 'ON', 'BE', 'FOR', 'OR', 'ALL', 'ANY', 'NOW', 'NEW', 'OPEN', 'CAN', 'ARE', 'CEO', 'ETF', 'IPO']);
const catalog = new Map(snapshot.stocks.map(stock => [stock.symbol, stock]));
const symbols = new Set([...catalog.keys(), ...Object.keys(STOCK_KR)]);
const entries = [...symbols].map(symbol => {
  const stock = catalog.get(symbol);
  const names = [...new Set([STOCK_KR[symbol], stock?.description, stock?.englishName,
    ...(EXTRA_ALIASES[symbol] ?? []), ...(COMPANY_NEWS_ALIASES[symbol] ?? [])].filter((name): name is string => !!name && name !== symbol && name.length >= 2))];
  const patterns = names.map(name => ({ needle: name.replace(/\s+/g, '').toLowerCase(), pattern: new RegExp(`(?<![가-힣A-Za-z0-9])${name.trim().split(/\s+/).map(escape).join('\\s*')}(?=$|[^가-힣A-Za-z0-9]|(?:은|는|이|가|을|를|의|에|와|과|도|만|에서|보다|처럼|이랑|랑)(?=$|[^가-힣A-Za-z0-9]))`, 'i') }));
  return { symbol, label: STOCK_KR[symbol] || stock?.description || symbol, patterns };
});
export function mentionedAssistantStocks(text: string) {
  const compact = text.replace(/\s+/g, '').toLowerCase();
  const tickers = new Set([...text.matchAll(/(?:\$|\b(?:NASDAQ|NYSE)\s*:\s*)?\b[A-Z][A-Z0-9.-]{0,10}\b|\b\d{6}(?:\.K[SQ])?\b/g)].map(match => {
    const token = match[0], symbol = token.replace(/^\$|^(?:NASDAQ|NYSE)\s*:\s*/, '');
    return commonWords.has(symbol) && token === symbol ? '' : symbol;
  }));
  const named = entries.flatMap(entry => entry.patterns.flatMap(({ needle, pattern }) => compact.includes(needle)
    ? [...text.matchAll(new RegExp(pattern.source, 'gi'))].map(match => ({ symbol: entry.symbol, start: match.index, end: match.index + match[0].length })) : []));
  const namedSymbols = new Set(named.filter(hit => !named.some(other => other.symbol !== hit.symbol
    && other.start <= hit.start && other.end >= hit.end && other.end - other.start > hit.end - hit.start)).map(hit => hit.symbol));
  return entries.filter(entry => tickers.has(entry.symbol) || (/\.K[SQ]$/.test(entry.symbol) && tickers.has(entry.symbol.slice(0, 6))) || namedSymbols.has(entry.symbol))
    .map(({ symbol, label }) => ({ symbol, label }));
}
function mentionedIndustries(text: string): AssistantIndustry[] {
  const focus: AssistantIndustry[] = [];
  // An industry may be the subject of a status question even without a direction verb.
  const chipSubject = /(?:^|[\s,?]|한국|국내|미국)반도체(?:은|는|가|도|만|쪽|주|업종|섹터|기업|회사|\s|$)/.test(text)
    && !/반도체(?:가|는|란)?\s*(?:뭐(?:야|예요)|무슨\s*뜻|무엇|어떻게\s*만)/.test(text)
    && /어때|어떤|흐름|상황|분위기|밀리|밀려|밀렸|뛰|움직|힘을\s*못|떨어|내려|하락|급락|올라|오르|상승|반등|빠지|빠졌|(?:는|도)[?!？.\s]*$/.test(text);
  if (chipSubject || /반도체\s*(?:주|업종|섹터|기업|회사)|\b(?:semiconductor|chip)\s+(?:stocks|sector|companies)\b/i.test(text)) focus.push('semiconductors');
  if (/기술주|기술\s*업종|정보기술\s*(?:주|업종)|\bIT\s*(?:주|업종)|\b(?:tech|technology)\s+(?:stocks|sector|companies)\b/i.test(text)) focus.push('technology');
  return focus;
}
const wholeMarket = (text: string) => /시장\s*전체|전체\s*(?:시장|증시)|증시\s*전체|\b(?:broad market|market[- ]wide)\b/i.test(text);
const mentionedMarket = (text: string): 'kr' | 'us' | undefined => /미국(?:의)?\s*(?:시장|증시|주식|기술주|기술\s*업종|IT\s*(?:주|업종)|반도체)|미장|나스닥|S&P\s*500|\b(?:US|U\.S\.|American)\s+(?:semiconductor|chip|tech|technology|stock)/i.test(text) ? 'us' : /한국(?:의)?\s*(?:시장|증시|주식|기술주|IT\s*(?:주|업종)|반도체)|국내\s*(?:시장|증시|주식|기술주|IT\s*(?:주|업종)|반도체)|국장|코스피|코스닥/.test(text) ? 'kr' : undefined;
export function resolveAssistantSubject(question: AssistantQuestion): { question: AssistantQuestion; candidates: { symbol: string; label: string }[] } {
  let matches = mentionedAssistantStocks(question.text);
  const countrySwitch = followUpMarket(question.text);
  const market = countrySwitch ?? mentionedMarket(question.text);
  let companyResearch = resolveCompanyResearch(question, matches);
  if (!companyResearch && /^(?:그럼|그러면|그 회사|이 회사|거기|수익|매출|비용|공모가)/.test(question.text) && !matches.length && !market && !mentionedIndustries(question.text).length) {
    const previous = question.history?.at(-1);
    if (previous) companyResearch = resolveCompanyResearch({ ...question, text: previous.question, history: [] }, mentionedAssistantStocks(previous.question));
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
    if (!industryFocus.length && (!market || countrySwitch)) for (const turn of [...(question.history ?? [])].reverse()) {
      if (turn.industryFocus !== undefined) { industryFocus = turn.industryFocus; break; }
      if (wholeMarket(turn.question) || turn.symbol && turn.symbol !== 'GENERAL') break;
      industryFocus = mentionedIndustries(turn.question);
      if (industryFocus.length) break;
    }
  }
  question = { ...question, industryFocus, ...(industryFocus.length ? { market: focusMarket } : {}) };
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

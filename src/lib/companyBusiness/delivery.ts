import { companyBusinessProfile, type CompanyBusinessProfile } from '../companyBusinessProfile';
import type { StoredIndustryProfile } from '../industryRegistry';
import type { PublishedBusiness } from './store';
import { getStockIdentityKey } from '@/utils/stockCurrency';

/** SEC conformed names carry filing metadata ("AMERICAN TOWER CORP /MA/", "TOYOTA MOTOR CORP/", "VERTEX … INC / MA").
 * Published source labels keep them (changing evidence would invalidate the review), so drop it when showing the link. */
export const secSourceLabel = (label: string) => label.replace(/\s*\/\s*(?:[A-Z]{2,3}|NEW)?\/?\s*·\s*/, ' · ');

/** 공시 영문 회사명 중 한국어 표기가 굳은 이름만 바꾼다(제품명 'Google Cloud' 같은 것은 그대로). */
export const koreanCompanyNames = <T extends string | undefined>(text: T): T => (text?.replace(/\bSamsung(?: Electronics)?\b(?!\s+[A-Z])/g, '삼성전자') ?? text) as T;

/** The page and AI answers must honor the same publication/withdrawal decision. */
export function deliveredCompanyBusiness(symbol: string, classification: StoredIndustryProfile, published: PublishedBusiness): CompanyBusinessProfile {
  const basic = companyBusinessProfile(symbol, classification);
  if (basic.level === 'restricted') return basic;
  if (published.status === 'published') {
    const p = published.profile;
    if (getStockIdentityKey(p.symbol) !== getStockIdentityKey(symbol)) return { symbol, origin: 'engine', level: 'missing', sources: [], availability: 'rechecking' };
    return companyBusinessProfile(symbol, classification, { symbol: p.symbol, level: 'detailed', origin: 'engine', version: p.version,
      validUntil: p.validUntil, sourcePublishedAt: p.sourcePublishedAt, summary: koreanCompanyNames(p.summary), customers: koreanCompanyNames(p.customers),
      revenue: koreanCompanyNames(p.revenue), watch: koreanCompanyNames(p.watch), sources: p.sources.map(source => ({ ...source, label: secSourceLabel(source.label) })) });
  }
  if (published.status === 'withheld' || published.status === 'unavailable') return { symbol, level: 'missing', origin: 'engine', sources: [],
    availability: published.status === 'withheld' ? 'rechecking' : 'unavailable' };
  return basic;
}

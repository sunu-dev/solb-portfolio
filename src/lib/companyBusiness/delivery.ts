import { companyBusinessProfile, type CompanyBusinessProfile } from '../companyBusinessProfile';
import type { StoredIndustryProfile } from '../industryRegistry';
import type { PublishedBusiness } from './store';
import { getStockIdentityKey } from '@/utils/stockCurrency';

/** SEC conformed names carry filing metadata ("AMERICAN TOWER CORP /MA/", "TOYOTA MOTOR CORP/", "VERTEX … INC / MA").
 * Published source labels keep them (changing evidence would invalidate the review), so drop it when showing the link. */
export const secSourceLabel = (label: string) => label.replace(/\s*\/\s*(?:[A-Z]{2,3}|NEW)?\/?\s*·\s*/, ' · ');

/** The page and AI answers must honor the same publication/withdrawal decision. */
export function deliveredCompanyBusiness(symbol: string, classification: StoredIndustryProfile, published: PublishedBusiness): CompanyBusinessProfile {
  const basic = companyBusinessProfile(symbol, classification);
  if (basic.level === 'restricted') return basic;
  if (published.status === 'published') {
    const p = published.profile;
    if (getStockIdentityKey(p.symbol) !== getStockIdentityKey(symbol)) return { symbol, origin: 'engine', level: 'missing', sources: [], availability: 'rechecking' };
    return companyBusinessProfile(symbol, classification, { symbol: p.symbol, level: 'detailed', origin: 'engine', version: p.version,
      validUntil: p.validUntil, sourcePublishedAt: p.sourcePublishedAt, summary: p.summary, customers: p.customers,
      revenue: p.revenue, watch: p.watch, sources: p.sources.map(source => ({ ...source, label: secSourceLabel(source.label) })) });
  }
  if (published.status === 'withheld' || published.status === 'unavailable') return { symbol, level: 'missing', origin: 'engine', sources: [],
    availability: published.status === 'withheld' ? 'rechecking' : 'unavailable' };
  return basic;
}

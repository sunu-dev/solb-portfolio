import { answerSentences } from './answerParagraphs';
import type { CompanyBusinessProfile } from './companyBusinessProfile';
import { companyStory } from './companyStories';
import { getCompanyEvidence } from './guideCompanyEvidence';

/** Assign each part of the public business description to one place in the detail. */
export function companyDetailCopy(business: CompanyBusinessProfile) {
  const story = business.level === 'detailed' && business.summary && business.origin !== 'engine' ? companyStory(business.symbol) : undefined;
  const guide = business.level === 'summary' && business.origin !== 'engine' ? getCompanyEvidence(business.symbol) : undefined;
  const [first, ...rest] = business.summary ? answerSentences(business.summary) : [];
  const hasMore = rest.length > 0 || business.level === 'detailed' || !!guide?.paths.earnings;
  const intro = story?.headline || (hasMore ? first : undefined);
  const continuation = intro && intro === first ? rest.join(' ') : business.summary;
  return { intro, continuation, story, guide };
}

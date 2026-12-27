import type { Metadata } from 'next';
import Diary from '@/components/newYear/Diary';
import { Questions } from '@/components/public/CalendarParts';
import PublicPage from '@/components/public/PublicPage';
import SharePage from '@/components/public/SharePage';
import { NEW_YEAR_FAQS, NEW_YEAR_PAGE } from '@/lib/newYear/copy';
import { loadNewYearDays } from '@/lib/newYear/daysFeed';
import { NEW_YEAR_HINT } from '@/lib/newYear/store';
import { publicMetadata } from '@/lib/publicMetadata';
import frame from '@/components/public/PublicPage.module.css';
import styles from './page.module.css';

const { path, name, title, description } = NEW_YEAR_PAGE;
export const metadata: Metadata = publicMetadata({ title, description, path });
/** 공식 일정이 옮겨지면 달력도 바뀌어야 한다. 실제로는 일정을 보관하는 시간(economicFeed.ts, 한 시간)을 따른다. */
export const revalidate = 86400;

export default async function NewYearPage() {
  return (
    <PublicPage trail={[{ name, path }]} wide>
      <script dangerouslySetInnerHTML={{ __html: NEW_YEAR_HINT }} />
      <Diary days={await loadNewYearDays()} />
      <div className={`${frame.container} ${styles.after}`}>
        <SharePage title={title} path={path} />
        <Questions items={NEW_YEAR_FAQS} />
      </div>
    </PublicPage>
  );
}

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import readingUI from '@/components/ui/ReadingUI.module.css';
import { CALENDAR_LINKS } from '@/config/siteLinks';
import { askLinkHref } from '@/lib/joobiAskLink';
import type { FlowStory, QnA, SourceLink } from '@/lib/publicCalendarCopy';
import styles from './PublicPage.module.css';

export function Flow({ steps }: { steps: [string, string][] }) {
  return <ol className={styles.flow}>{steps.map(([title, body]) => <li key={title}><strong>{title}</strong><span>{body}</span></li>)}</ol>;
}

export function FlowStories({ stories }: { stories: FlowStory[] }) {
  if (stories.length === 1) {
    const { story } = stories[0];
    return <><Flow steps={story.steps} /><Example example={story.example} exception={story.exception} /></>;
  }
  return (
    <div className={styles.folds}>
      {stories.map(({ title, story }, index) => (
        <details key={title} className={styles.fold} open={index === 0}>
          <summary className={readingUI.disclosure}>{title}</summary>
          <div><Flow steps={story.steps} /><Example example={story.example} exception={story.exception} /></div>
        </details>
      ))}
    </div>
  );
}

function Example({ example, exception }: { example: string; exception: string }) {
  return <div className={styles.example}><p><strong>예를 들면</strong>{example}</p><p><strong>꼭 그렇지는 않아요</strong>{exception}</p></div>;
}

export function Questions({ items }: { items: QnA[] }) {
  return (
    <section className={styles.section} aria-labelledby="questions">
      <h2 id="questions">자주 묻는 질문</h2>
      <div className={styles.folds}>
        {items.map(({ question, answer }) => (
          <details key={question} className={styles.fold}>
            <summary className={readingUI.disclosure}>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function Sources({ items, checkedOn }: { items: SourceLink[]; checkedOn: string }) {
  return (
    <section className={styles.section} aria-labelledby="sources">
      <h2 id="sources">어디에서 가져왔나요?</h2>
      <p className={styles.checked}>{checkedOn}에 아래 자료와 맞춰 봤어요.</p>
      <ul className={styles.sources}>
        {items.map(({ label, url }) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{label}</a></li>)}
      </ul>
    </section>
  );
}

/** 읽은 사람이 자기 종목으로 이어 가는 자리. 가입하지 않아도 되는 것만 권한다. */
export function Offer({ title, ask }: { title: string; ask: string }) {
  return (
    <section className={styles.offer} aria-labelledby="offer">
      <h2 id="offer">{title}</h2>
      <p>종목 하나를 고르면 오늘 가격과 새 소식, 다음 실적 발표 날짜를 쉬운 말로 보여 드려요. 가입하지 않아도 볼 수 있어요.</p>
      <div className={styles.offerActions}>
        <Link href="/about" prefetch={false} className={styles.primary}>내 종목 골라 보기 <ArrowRight size={18} aria-hidden="true" /></Link>
        <Link href={askLinkHref(ask)} prefetch={false} className={styles.secondary}>주비에게 물어보기</Link>
      </div>
    </section>
  );
}

const ASIDE_NOTE: Record<string, string> = {
  '/calendar': '발표와 쉬는 날을 한 해로 모아 보기',
  '/calendar/us-cpi': '미국 물가가 얼마나 올랐는지',
  '/calendar/fomc': '미국 기준금리를 정하는 날',
  '/calendar/us-jobs': '미국 일자리와 실업률',
  '/calendar/us-pce': '연준이 보는 물가',
  '/calendar/bok': '우리나라 기준금리를 정하는 날',
  '/calendar/kr-holidays': '한국 증시가 쉬는 날',
  '/calendar/us-holidays': '미국 증시가 쉬는 날',
  '/calendar/kr-hours': '저녁 8시까지 열리는 애프터마켓까지',
  '/calendar/us-hours': '프리마켓부터 애프터마켓까지',
};
export function OtherCalendars({ current }: { current: string }) {
  return (
    <aside className={styles.aside} aria-labelledby="others">
      <div className={styles.asideInner}>
        <h2 id="others">다른 일정도 볼까요?</h2>
        <ul>{CALENDAR_LINKS.filter(link => link.href !== current).map(link => (
          <li key={link.href}><Link href={link.href} prefetch={false}>{link.label}<small>{ASIDE_NOTE[link.href]}</small></Link></li>
        ))}</ul>
      </div>
    </aside>
  );
}

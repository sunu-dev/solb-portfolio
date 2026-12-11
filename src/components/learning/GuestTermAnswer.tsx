'use client';
import { BookOpen } from 'lucide-react';
import FinancialText from '@/components/common/FinancialText';
import { financialTerm } from '@/lib/financialTerms';
import { openStockDictionary } from '@/lib/dictionaryNavigation';
import { withEunNeun } from '@/utils/koreanJosa';
import styles from './GuestTermAnswer.module.css';

/**
 * 로그인 전 개념 질문에 주식사전 설명으로 바로 답한다. AI를 부르지 않고 이용 횟수도 쓰지 않는다.
 * 뜻 → 예시 → (비교할 말) → 사전·출처 → 로그인하면 내 종목과 이어서 묻기 순서로 보여준다.
 */
export default function GuestTermAnswer({ termId, compareId }: { termId: string; compareId?: string }) {
  const term = financialTerm(termId);
  if (!term) return null;
  const compare = compareId ? financialTerm(compareId) : undefined;
  const [name, ...description] = term.title.split(' · ');
  const compareName = compare?.title.split(' · ')[0];
  return <div className={styles.answer} data-guest-term={term.id}>
    <p className={styles.name}><strong>{name}</strong>{description.length > 0 && <span>{description.join(' · ')}</span>}</p>
    <p><FinancialText current={term.id}>{term.meaning}</FinancialText></p>
    {term.example && <div className={styles.note}><h4>예시</h4><p>{term.example}</p></div>}
    {compare && compareName && <div className={styles.note}><h4>{withEunNeun(compareName)}</h4><p><FinancialText current={compare.id}>{compare.meaning}</FinancialText></p></div>}
    <div className={styles.actions}>
      <button type="button" className={styles.dictionary} aria-haspopup="dialog" onClick={() => openStockDictionary(term.id)}>
        <BookOpen size={17} aria-hidden="true" />사전에서 자세히 보기
      </button>
      <a className={styles.source} href={term.source} target="_blank" rel="noopener noreferrer">설명의 공식 출처 <span className="sr-only">(새 창)</span></a>
    </div>
    <div className={styles.login}>
      <p>로그인하면 내 종목과 연결해 더 물어볼 수 있어요.</p>
      <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('open-login'))}>로그인하고 이어서 묻기</button>
    </div>
  </div>;
}

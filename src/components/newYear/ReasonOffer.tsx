'use client';

import { useState } from 'react';
import BottomSheet from '@/components/common/BottomSheet';
import appUI from '@/components/ui/AppUI.module.css';
import { canOfferGuestWatchlist } from '@/lib/guestWatchlistTransfer';
import { keepReasons, notePlace, type KeptReasons, type NotePlace } from '@/lib/newYear/account';
import { answerKeep, readNewYearPage, writtenReasons } from '@/lib/newYear/store';
import { usePortfolioStore } from '@/store/portfolioStore';
import styles from './home.module.css';

const WHERE: Record<NotePlace, string> = { investing: '보유 종목의 메모로', watching: '관심 종목의 메모로', new: '관심 종목에 담고 메모로' };

/**
 * 새해 첫 장에서 '계좌에 넣어 두기'를 고른 사람에게 로그인한 홈에서 이어 묻는다. 적은 이유만 종목 메모로 들어간다.
 * 닫기만 하면 이번에는 다시 묻지 않고, 고른 것은 남겨 다음에 다시 묻는다.
 */
export default function ReasonOffer({ onDone }: { onDone: () => void }) {
  const ready = usePortfolioStore(state => canOfferGuestWatchlist(state)), stocks = usePortfolioStore(state => state.stocks);
  const [reasons] = useState(() => writtenReasons(readNewYearPage()).map(reason => ({ ...reason, place: notePlace(usePortfolioStore.getState().stocks, reason.symbol).place })));
  const [result, setResult] = useState<KeptReasons | null>(null);
  if (!reasons.length || (!result && !ready)) return null;
  const put = () => { if (!canOfferGuestWatchlist()) return; setResult(keepReasons(reasons)); answerKeep(); };

  return <BottomSheet isOpen onClose={onDone} desktopVariant ariaLabel="산 이유를 종목 메모에 넣기">
    <div className={styles.offer}>
      {!result ? <>
        <h2>산 이유를 종목 메모에 넣을까요?</h2>
        <ul>{reasons.map(({ symbol, name, text }) => <li key={symbol}><b>{name}</b><span>{text}</span><small>{WHERE[notePlace(stocks, symbol).place]}</small></li>)}</ul>
        <p>떡과 동그라미, 도장은 계좌로 옮기지 않고 지금 쓰는 브라우저에 그대로 둬요.</p>
        <div className={styles.answers}>
          <button type="button" className={appUI.secondaryButton} onClick={() => { answerKeep(); onDone(); }}>그대로 두기</button>
          <button type="button" className={appUI.primaryButton} onClick={put}>메모에 넣기</button>
        </div>
      </> : <>
        <h2 role="status">{result.kept.length ? `${result.kept.length}개 종목의 메모에 넣었어요` : '메모에 넣지 못했어요'}</h2>
        {result.holding && <p>보유 종목이 하루에 크게 오르거나 내리면, 그날 홈에서 적은 이유를 다시 보여 드려요.</p>}
        {result.overLimit.length > 0 && <p>종목은 50개까지 등록할 수 있어서 {result.overLimit.join(', ')}에는 넣지 못했어요.</p>}
        <button type="button" className={appUI.primaryButton} onClick={onDone}>확인</button>
      </>}
    </div>
  </BottomSheet>;
}

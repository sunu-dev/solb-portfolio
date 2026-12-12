'use client';

import { useEffect, useState, type ComponentProps } from 'react';
import OverlayCloseButton from '@/components/ui/OverlayCloseButton';
import overlay from '@/components/ui/OverlayHeader.module.css';
import { isKoreanStockSymbol } from '@/utils/stockCurrency';
import { parseConversationContext } from '@/lib/joobiConversation';
import { peekPendingQuestion } from '@/lib/joobiPendingQuestion';
import { usePersonalDictionary } from './PersonalLearningProvider';
import { useConversationEntry } from './JoobiConversationProvider';
import styles from './JoobiAssistantLauncher.module.css';

type Chat = typeof import('./AskJoobi').default;
type Props = ComponentProps<Chat> & { onClose: () => void };
let ready: Chat | undefined;

/** Keep the dismiss action available while the chat bundle is in flight, including on a full-screen phone. */
export default function DeferredJoobiChat(props: Props) {
  const { owner } = usePersonalDictionary();
  const [pending] = useState(() => owner === 'guest' ? null : peekPendingQuestion());
  const symbol = props.symbol ?? pending?.symbol;
  const defaultMarket = symbol && !isKoreanStockSymbol(symbol) ? 'us' : 'kr';
  const entry = useConversationEntry(`${symbol ?? 'GENERAL'}:${defaultMarket}:1d`, symbol, owner, !!pending);
  const [ChatView, setChatView] = useState(() => ready);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (ChatView) return;
    let active = true;
    void import('./AskJoobi').then(({ default: Chat }) => {
      ready = Chat;
      if (active) setChatView(() => Chat);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [ChatView]);

  if (ChatView && entry) return <ChatView {...props} initialContext={parseConversationContext(entry) ?? undefined} />;
  return <div className={`${overlay.header} ${styles.loadingHeader}`}>
    <p role="status" className={overlay.titleBlock}>{failed ? '질문창을 불러오지 못했어요. 잠시 후 다시 열어주세요.' : !entry ? '최근 대화를 불러오고 있어요.' : '질문 입력창을 열고 있어요.'}</p>
    <OverlayCloseButton label={props.embedded ? '주비 질문창 닫기' : '질문 접기'} onClick={props.onClose} />
  </div>;
}

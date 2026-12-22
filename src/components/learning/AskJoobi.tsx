'use client';
import { JOOBI_STAGES, pricePreviewFromEvidence, type JoobiPricePreview, type JoobiStage } from '@/lib/joobiProgress';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronDown, ChevronRight, CornerDownLeft, History, X } from 'lucide-react';
import { JoobiRequestError, withRequestSignal, readJoobiResponse, joobiRequestErrorMessage } from '@/lib/joobiRequest';
import JoobiAnswerBody from './JoobiAnswerBody';
import { ASSISTANT_QUESTION, GENERAL_SUBJECT, QUESTION_LIMIT } from '@/lib/assistantQuestion';
import { useAnalysisQuota } from '@/hooks/useAnalysisQuota';
import { AI_PAUSED_MESSAGE } from '@/utils/analysisQuota';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { isKoreanStockSymbol } from '@/utils/stockCurrency';
import { usePortfolioStore } from '@/store/portfolioStore';
import { ASSISTANT_INDUSTRIES, ASSISTANT_PERIOD_LABELS, ASSISTANT_PERIODS, INDUSTRY_TOPICS, type AssistantPeriod } from '@/lib/assistantEvidence';
import { isSectorOutlookText } from '@/lib/assistantSectorOutlook';
import { useJoobiConversation } from './JoobiConversationProvider';
import type { ConversationContext } from '@/lib/joobiConversation';
import { usePersonalDictionary } from './PersonalLearningProvider';
import JoobiAvatar from './JoobiAvatar';
import PriceStrip from './JoobiPriceStrip';
import JoobiStageScene from './JoobiStageScene';
import AnswerFeedback, { SharedAnswerCases } from './AnswerFeedback';
import chat from './JoobiChat.module.css';
import reading from '@/components/ui/ReadingUI.module.css';
import OverlayCloseButton from '@/components/ui/OverlayCloseButton';
import overlay from '@/components/ui/OverlayHeader.module.css';
import { STOCK_KR } from '@/config/constants';
import { assistantAsksBack, assistantSmallTalk, assistantSmallTalkReply } from '@/lib/assistantSmallTalk';
import { assistantChoiceClarification, assistantShortReply } from '@/lib/assistantIntent';
import { savePendingQuestion, takePendingQuestion } from '@/lib/joobiPendingQuestion';
import { assistantUnsupportedPeriodReply } from '@/lib/assistantPeriod';
import { isAssistantSessionReference } from '@/lib/assistantSession';
import ConversationHistory, { ConversationSaveStatus } from './ConversationHistory';
import { assistantFollowUpStyleText } from '@/lib/assistantFollowUp';
import { guestFollowUps, guestOfflineAnswer, joobiStarters } from '@/lib/joobiGuestAnswer';
import type { ConversationAnswer } from '@/lib/joobiConversation';
import { usageEvent } from '@/lib/usageTelemetry';
import GuestTermAnswer from './GuestTermAnswer';
import { guestQuestionUsedToday, markGuestQuestionUsed } from '@/lib/guestQuestion';
import { isAdultBirthDate } from '@/lib/aiAgeGate';

/** 로그인 전 개념 질문에 주식사전 설명으로 바로 답한 차례. 화면에서만 쓰고 AI 대화 맥락으로 보내지 않는다. */
type GuestTermTurn = ConversationAnswer & { guestTerm?: { termId: string; compareId?: string } };

function ConversationOptions({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  useFocusTrap(true, ref, onClose);
  return <div className={chat.optionsBackdrop}>
    <section ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className={chat.optionsPanel} tabIndex={-1}>
      <header><h3 id={titleId} tabIndex={-1} data-dialog-initial-focus>{title}</h3><button type="button" onClick={onClose} aria-label="설정 닫고 대화로 돌아가기"><X size={20} aria-hidden="true" /></button></header>
      <div className={chat.optionsBody}>{children}</div>
      <footer><button type="button" className={chat.send} onClick={onClose}>대화로 돌아가기</button></footer>
    </section>
  </div>;
}


const samePricePreview = (a?: JoobiPricePreview | null, b?: JoobiPricePreview | null) => !!a && !!b && a.day === b.day && a.baselineDay === b.baselineDay
  && a.sessionState === b.sessionState && a.quoteAt === b.quoteAt && a.period === b.period && a.calendar === b.calendar && a.answerDay === b.answerDay && a.marketZone === b.marketZone
  && a.otherWindow?.period === b.otherWindow?.period && a.otherWindow?.quoteAt === b.otherWindow?.quoteAt
  && a.otherWindow?.day === b.otherWindow?.day && a.otherWindow?.baselineDay === b.otherWindow?.baselineDay
  && a.otherWindow?.sessionState === b.otherWindow?.sessionState && a.otherWindow?.changePercent === b.otherWindow?.changePercent
  && a.prices.length === b.prices.length && a.prices.every((price, index) => price.symbol === b.prices[index].symbol && price.label === b.prices[index].label && price.changePercent === b.prices[index].changePercent);
export default function AskJoobi({ symbol: initialSymbol, name: initialName, initialContext, embedded = false, notice, onClose, initialQuestion }: {
  symbol?: string; name?: string; initialContext?: ConversationContext;
  embedded?: boolean; notice?: ReactNode; onClose?: () => void;
  /** 소개 화면 등에서 링크로 가져온 질문. 입력창에 채우기만 하고 보내지 않는다(쓰던 초안이 있으면 그대로 둔다). */
  initialQuestion?: string;
}) {
  const { owner, entries } = usePersonalDictionary();
  const stocks = usePortfolioStore(state => state.stocks);
  const available = [...new Map([...stocks.investing, ...stocks.watching].filter(stock => !stock.demo).map(stock => [stock.symbol, stock])).values()];
  const [symbol, setSymbol] = useState(initialContext?.symbol ?? initialSymbol ?? GENERAL_SUBJECT);
  const [market, setMarket] = useState<'kr' | 'us'>(initialContext?.market ?? (initialSymbol && !isKoreanStockSymbol(initialSymbol) ? 'us' : 'kr'));
  const [period, setPeriod] = useState<AssistantPeriod>(initialContext?.period ?? '1d');
  const { question, setQuestion, answers, setAnswers, clear, copyDraftTo } = useJoobiConversation(`${symbol}:${market}:${period}`);
  const [options, setOptions] = useState<'context' | 'privacy' | 'history' | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [consent, setConsent] = useState(false);
  // 비로그인 질문 1개: 보내기 전에 만 18세 이상인지 생년월일로 확인한다(저장하지 않음).
  const [guestAge, setGuestAge] = useState<'idle' | 'asking' | 'confirmed'>('idle');
  const [birthDate, setBirthDate] = useState('');
  const [guestLimit, setGuestLimit] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [failedQuestion, setFailedQuestion] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState('');
  const [stage, setStage] = useState<JoobiStage>('checking');
  const [pricePreview, setPricePreview] = useState<JoobiPricePreview | null>(null);
  const [candidates, setCandidates] = useState<{ symbol: string; label: string }[]>([]);
  const [confirmedSymbol, setConfirmedSymbol] = useState<string | undefined>(undefined);
  const answer = answers.at(-1);
  const lastAnswered = answers.findLast(item => !item.local);
  // 주비가 방금 되물었다면 "네", "아니요"는 맞장구가 아니라 그 물음에 대한 답이에요. 한 글자여도 보낼 수 있어요.
  const answersJoobi = owner !== 'guest' && !!answer && !answer.local && assistantAsksBack(answer.currentStatus);
  const repliesToJoobi = (text: string) => answersJoobi && assistantShortReply(text);
  const clarifiesChoice = (text: string) => !!assistantChoiceClarification(text, answer?.currentStatus);
  const tooShort = (text: string) => text.length < 2 && !repliesToJoobi(text) && !clarifiesChoice(text);
  const guest = owner === 'guest';
  const starters = joobiStarters(symbol === GENERAL_SUBJECT, guest);
  const entryName = initialName?.trim();
  const stockLabel = (ticker: string, alternate?: string) => {
    if (ticker === initialSymbol && entryName && entryName.toUpperCase() !== ticker.toUpperCase()) return entryName;
    return STOCK_KR[ticker] || alternate || ticker;
  };
  const subject = symbol === GENERAL_SUBJECT ? `${market === 'kr' ? '한국' : '미국'} 시장` : stockLabel(symbol, available.find(stock => stock.symbol === symbol)?.name);
  // 머리말은 지금 이어지는 대화의 대상을 보여준다. 다른 종목을 물어 답을 받았으면(서버도 다음 질문을 그 종목으로 잇는다) 그 종목으로.
  // 2026-12-19: 삼성전자 화면에서 마이크론을 물었는데 머리말이 '삼성전자'로 남았다. 대화 저장 단위(기본값)는 바꾸지 않는다.
  const headerSymbol = lastAnswered?.symbol && lastAnswered.symbol !== symbol ? lastAnswered.symbol : symbol;
  const headerSubject = headerSymbol === symbol ? subject : headerSymbol === GENERAL_SUBJECT
    ? `${(lastAnswered?.market ?? market) === 'kr' ? '한국' : '미국'} 시장` : stockLabel(headerSymbol, available.find(stock => stock.symbol === headerSymbol)?.name);
  const transcript = useRef<HTMLDivElement>(null);
  const transcriptContent = useRef<HTMLDivElement>(null);
  const [showLatestQuestion, setShowLatestQuestion] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const fillQuestion = (text: string) => { setConfirmedSymbol(undefined); setCandidates([]); setQuestion(text); input.current?.focus(); };
  const resetConversation = () => { clear(); setFailedQuestion(null); setError(''); setStopped(false); setConfirmClear(false); };
  const resetTransient = () => { setFailedQuestion(null); setConfirmedSymbol(undefined); setCandidates([]); setError(''); setStopped(false); setConfirmClear(false); };
  const changeContext = (nextSymbol: string, nextMarket = market, nextPeriod = period) => {
    if (loading) return;
    copyDraftTo(`${nextSymbol}:${nextMarket}:${nextPeriod}`);
    setSymbol(nextSymbol); setMarket(nextMarket); setPeriod(nextPeriod); resetTransient();
  };
  const chooseSymbol = (next: string) => changeContext(next, next === GENERAL_SUBJECT ? market : isKoreanStockSymbol(next) ? 'kr' : 'us');
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const latestMessage = useRef<HTMLElement>(null);
  const unfinished = useRef<string | null>(null);
  const pendingMessage = useRef<HTMLDivElement>(null);
  const quota = useAnalysisQuota(true);
  const id = useId();
  const scrollConversationTo=useCallback((element:HTMLElement|null, nearest=false)=>{
    const view=transcript.current;
    if(!element) return;
    if(!embedded || !view){element.scrollIntoView({block:nearest?'nearest':'start',behavior:'instant'});return;}
    const target=element.getBoundingClientRect(),bounds=view.getBoundingClientRect();
    if(nearest&&target.top>=bounds.top&&target.bottom<=bounds.bottom)return;
    view.scrollTo({top:view.scrollTop+target.top-bounds.top-12,behavior:'instant'});
  },[embedded]);
  const contextKey = `${symbol}:${market}:${period}`;
  const scrolledContext = useRef<string | null>(null);
  useEffect(() => {
    if (!answers.length) { scrolledContext.current = null; return; }
    if (scrolledContext.current === contextKey) return;
    scrolledContext.current = contextKey;
    scrollConversationTo(latestMessage.current);
  }, [contextKey, answers.length, scrollConversationTo]);

  useEffect(() => () => {
    request.current?.abort(); request.current = null;
    const pending = unfinished.current;
    if (pending) setQuestion(draft => draft || pending);
    unfinished.current = null;
  }, [setQuestion]);
  // 마우스·키보드 환경에서는 질문창을 열자마자 바로 적을 수 있게 한다.
  // 터치 기기에서는 화면 키보드가 대화를 가리지 않도록 자동으로 열지 않는다.
  useEffect(() => {
    if (!embedded || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) return;
      input.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [embedded]);
  useEffect(() => {
    if (initialQuestion) setQuestion(draft => draft || initialQuestion);
  }, [initialQuestion, setQuestion]);
  // 이용 기록: 질문창이 열린 순간(어떤 종목·질문인지는 남기지 않는다).
  useEffect(() => { usageEvent('ask_open'); }, []);
  useEffect(() => {
    if (owner === 'guest') return;
    const pending = takePendingQuestion();
    if (pending) setQuestion(draft => draft || pending.text);
  }, [owner, setQuestion]);
  useEffect(() => {
    const discard = () => {
      request.current?.abort(); request.current = null; unfinished.current = null;
      setLoading(false); setPendingQuestion(null); setFailedQuestion(null); setConsent(false); setPricePreview(null);
      setConfirmClear(false); setError(''); setStopped(false);
    };
    window.addEventListener('solb-user-storage-clearing', discard);
    return () => window.removeEventListener('solb-user-storage-clearing', discard);
  }, []);
  useEffect(() => {
    if (pendingQuestion || failedQuestion) scrollConversationTo(pendingMessage.current, true);
  }, [pendingQuestion, failedQuestion, scrollConversationTo]);
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = '44px';
    if (question) field.style.height = `${Math.min(112, Math.max(44, field.scrollHeight))}px`;
  }, [question]);
  useEffect(() => {
    const view = transcript.current;
    const content = transcriptContent.current;
    if (!view || !content || !embedded) return;
    let frame = 0;
    const update = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const latest = pendingMessage.current ?? latestMessage.current;
        setShowLatestQuestion(!!latest && latest.getBoundingClientRect().top > view.getBoundingClientRect().bottom);
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(view);
    observer.observe(content);
    view.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      view.removeEventListener('scroll', update);
      cancelAnimationFrame(frame);
    };
  }, [embedded, answers.length, loading, failedQuestion]);
  const stopWaiting = (event: React.MouseEvent<HTMLButtonElement>) => {
    // Prevent this click from submitting if React replaces the stop control.
    event.preventDefault();
    request.current?.abort(); request.current = null;
    quota.refresh();
    setQuestion(draft => draft || pendingQuestion || '');
    setFailedQuestion(pendingQuestion);
    unfinished.current = null;
    setPendingQuestion(null); setLoading(false); setStopped(true); setPricePreview(null);
    input.current?.focus();
  };
  const sendQuestion = async (agreed: boolean, retryQuestion?: string, selectedSymbol: string | null | undefined = confirmedSymbol, guestMode = false) => {
    const submittedQuestion = (retryQuestion ?? question).trim();
    if (request.current || !agreed || tooShort(submittedQuestion) || quota.remaining === 0) return;
    usageEvent('ask_sent');
    const controller = new AbortController(); request.current = controller;
    let answered = false;
    let phase: 'session' | 'answer' = 'session';
    setLoading(true); setFailedQuestion(null); setError(''); setStopped(false); setCandidates([]); setStage('checking'); setPricePreview(null);
    // 바로 위 답변에 이미 보이는 숫자는 다시 보여주지 않는다.
    const shownPrices = answers.findLast(item => item.pricePreview)?.pricePreview;
    let preview: JoobiPricePreview | undefined;
    // Make room for the reply on phones; do not refocus the composer when it arrives.
    input.current?.blur();
    unfinished.current = submittedQuestion;
    setPendingQuestion(submittedQuestion);
    // A manual retry sends the failed question, not the next draft being composed.
    if (!retryQuestion || question.trim() === submittedQuestion) setQuestion('');
    const timeout = setTimeout(() => controller.abort(), 110_000);
    try {
      let authorization: Record<string, string> = {};
      if (!guestMode) {
        const { supabase } = await import('@/lib/supabase');
        const { data: { session } } = await withRequestSignal(supabase.auth.getSession(), controller.signal);
        if (request.current !== controller) return;
        if (!session || session.user.id !== owner) { setError('로그인한 뒤 질문할 수 있어요.'); return; }
        authorization = { Authorization: `Bearer ${session.access_token}` };
      }
      phase = 'answer';
      const response = await fetch('/api/ai-analysis', { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson', ...authorization },
        body: JSON.stringify({ questionId: ASSISTANT_QUESTION.id, questionText: submittedQuestion, confirmedSymbol: selectedSymbol ?? undefined, questionConsent: true, ...(guestMode ? { guestAdultConfirmed: true } : {}), symbol, questionPeriod: period, questionMarket: market, historySymbol: symbol,
          questionHistory: answers.filter(item => !item.local).slice(-3).map(item => ({ symbol: item.symbol, market: item.market, period: item.period, sessionReference: item.sessionReference, industryFocus: item.industryFocus, question: item.question, answer: [item.createdAt ? `이전 답변 작성 시각: ${item.createdAt} (당시 자료 기준)` : '', item.currentStatus, ...item.keyAdvice, ...(item.assistantInsights ?? []).map(insight => insight.text), item.conclusion.desc].join('\n').slice(0, 1800) })),
          unclearTerms: entries.filter(entry => entry.familiarity === 'confused' && entry.termId).slice(0, 8).map(entry => entry.termId) }) });
      const data = await readJoobiResponse(response, next => { if (request.current === controller) setStage(next); },
        next => { if (request.current !== controller || samePricePreview(next, shownPrices)) return; preview = next; setPricePreview(next); });
      if (request.current !== controller) return;
      const acceptedQuota = guestMode || quota.acceptResponse(data, owner);
      if (guestMode && data.code === 'guest_daily_limit') { markGuestQuestionUsed(); setGuestLimit(true); usageEvent('guest_limit'); }
      if (!response.ok || !data.success) {
        // A write may have succeeded even if its acknowledgement was lost.
        // Refresh once; never automatically resend a potentially charged request.
        if (!acceptedQuota) quota.refresh(); if (Array.isArray(data.candidates)) setCandidates(data.candidates.filter((item: { symbol?: unknown; label?: unknown }) => typeof item.symbol === 'string' && typeof item.label === 'string').slice(0, 4)); setError(data.code === 'daily_user_limit' ? '' : (data.httpStatus ?? response.status) === 401 ? '로그인이 만료됐어요. 다시 로그인한 뒤 보내주세요.' : typeof data.error === 'string' ? data.error : '답변 서버가 요청을 처리하지 못했어요. 잠시 후 다시 보내주세요.'); return; }
      if (typeof data.report?.currentStatus !== 'string' || !Array.isArray(data.report.keyAdvice) || !data.report.keyAdvice.every((item: unknown) => typeof item === 'string') || typeof data.report.conclusion?.desc !== 'string') throw new JoobiRequestError('format');
      // A completed two-day reply needs its own dated evidence even when the loading preview repeated the previous turn.
      const evidence = data.report.assistantEvidence;
      if (evidence?.period === '1d' && evidence.otherWindow?.period === '1d' && evidence.price && evidence.otherWindow.price
        && evidence.price.day !== evidence.otherWindow.price.day && Array.isArray(evidence.comparisons)) {
        preview = pricePreviewFromEvidence(evidence) ?? preview;
      }
      setAnswers(previous => [...previous, { ...data.report, ...(preview ? { pricePreview: preview } : {}), turnId: (previous.at(-1)?.turnId ?? -1) + 1, question: submittedQuestion, symbol: data.subject?.symbol ?? symbol, market: data.subject?.market ?? market, period: data.subject?.period ?? period,
        sessionReference: isAssistantSessionReference(data.subject?.sessionReference) ? data.subject.sessionReference : undefined,
        industryFocus: Array.isArray(data.subject?.industryFocus) ? ASSISTANT_INDUSTRIES.filter(industry => data.subject.industryFocus.includes(industry)) : undefined }]);
      answered = true;
      if (guestMode) markGuestQuestionUsed();
      requestAnimationFrame(() => {
        scrollConversationTo(latestMessage.current);
        // A reply must not interrupt someone already typing their next question.
        if (!input.current || document.activeElement !== input.current) {
          heading.current?.focus({ preventScroll: true });
        }
      });
    } catch (error) { if (request.current === controller) {
      setError(joobiRequestErrorMessage(error, controller.signal.aborted, typeof navigator !== 'undefined' && navigator.onLine === false, phase));
      if (!guestMode) quota.refresh();
    } }
    finally { clearTimeout(timeout); if (request.current === controller) {
      request.current = null; unfinished.current = null; setLoading(false); setPendingQuestion(null); setPricePreview(null);
      if (!answered) { setFailedQuestion(submittedQuestion); setQuestion(draft => draft || submittedQuestion); }
    } }
  };
  // 인사·감사·맞장구는 AI에 보내지 않고 바로 답해요. 횟수·로그인·전송 동의가 필요 없어요.
  // 그저께·11월 27일·3개월처럼 주비가 정확히 볼 수 없는 기간도 다른 날로 답하지 않고 화면에서 바로 알려줘요.
  const replyLocally = (text: string) => {
    const clarification = assistantChoiceClarification(text, answer?.currentStatus);
    const kind = assistantSmallTalk(text);
    const unsupportedPeriod = clarification || kind ? null : assistantUnsupportedPeriodReply(text);
    if ((!kind && !clarification && !unsupportedPeriod) || request.current) return false;
    // 주비의 물음에 답한 "네"나 되묻는 "네?"는 다음 질문이에요. "알겠어요" 같은 맞장구는 그대로 화면에서 답해요.
    // 로그인 전이거나 오늘 질문을 다 썼으면 보낼 수 없으니 이때도 화면에서 답해요.
    if (!clarification && kind === 'acknowledge' && owner !== 'guest' && quota.remaining !== 0 && (repliesToJoobi(text) || /[?？]/.test(text))) return false;
    const reply = clarification ?? unsupportedPeriod?.reply ?? assistantSmallTalkReply(kind!, { subject: symbol === GENERAL_SUBJECT ? undefined : subject, hasConversation: !!lastAnswered });
    setAnswers(previous => [...previous, { local: true, turnId: (previous.at(-1)?.turnId ?? -1) + 1, question: text, symbol, market, period,
      currentStatus: reply, keyAdvice: [], conclusion: { desc: '' }, followUps: unsupportedPeriod ? unsupportedPeriod.followUps
        : kind === 'farewell' ? [] : lastAnswered?.followUps?.length ? lastAnswered.followUps : starters }]);
    setQuestion(''); resetTransient();
    requestAnimationFrame(() => scrollConversationTo(latestMessage.current));
    return true;
  };
  // 로그인 전 개념 질문(기본 질문 표에 적힌 것, 또는 사전 단어 하나를 그대로 묻는 말)은 주식사전 설명으로 바로 답해요.
  // AI·이용 횟수·로그인이 필요 없어요. 실시간 자료나 내 종목이 필요한 질문은 그대로 로그인으로 이어져요.
  const answerFromDictionary = (text: string) => {
    if (!guest || request.current) return false;
    const found = guestOfflineAnswer(text);
    if (!found) return false;
    const turn: GuestTermTurn = { local: true, turnId: 0, question: text, symbol, market, period,
      currentStatus: '', keyAdvice: [], conclusion: { desc: '' }, followUps: guestFollowUps(found), guestTerm: found };
    setAnswers(previous => [...previous, { ...turn, turnId: (previous.at(-1)?.turnId ?? -1) + 1 }]);
    setQuestion(''); resetTransient();
    usageEvent('learning_open');
    requestAnimationFrame(() => {
      scrollConversationTo(latestMessage.current);
      // 누른 질문 버튼이 사라지므로 새 답의 제목으로 옮겨요. 입력창에서 쓰는 중이면 그대로 둬요.
      if (!input.current || document.activeElement !== input.current) heading.current?.focus({ preventScroll: true });
    });
    return true;
  };
  const ask = (event: React.FormEvent) => {
    event.preventDefault();
    if (request.current || question.trim().length < 1) return;
    if (replyLocally(question.trim())) return;
    if (answerFromDictionary(question.trim())) return;
    if (tooShort(question.trim()) || quota.remaining === 0) return;
    if (owner === 'guest') {
      // 비로그인은 하루 1개까지 답해요. 오늘 이미 물었으면 로그인으로, 처음이면 만 18세 확인 뒤 보내요.
      if (guestLimit || guestQuestionUsedToday()) { usageEvent('guest_limit'); savePendingQuestion(question, symbol === GENERAL_SUBJECT ? undefined : symbol); window.dispatchEvent(new CustomEvent('open-login')); return; }
      if (guestAge !== 'confirmed') { setGuestAge('asking'); setError(''); return; }
      void sendQuestion(true, undefined, confirmedSymbol, true);
      return;
    }
    setConsent(true);
    void sendQuestion(true);
  };
  const followUpSends = consent && owner !== 'guest';
  const followUpsFromDictionary = guest && !!answer?.followUps?.length && answer.followUps.every(text => !!guestOfflineAnswer(text));
  const followUpHint = question.trim() ? '작성 중인 질문을 먼저 보내거나 비워 주세요.' : followUpSends ? '누르면 질문 1회를 사용해요.'
    : followUpsFromDictionary ? '누르면 주식사전 설명을 바로 보여드려요.' : '누르면 입력창에 담겨요.';
  // 로그인 전에는 기본 질문·이어 묻기 중 사전으로 답할 수 있는 것만 바로 답하고, 나머지는 입력창에 담아요.
  const chooseStarter = (text: string) => { if (!answerFromDictionary(text)) fillQuestion(text); };
  const chooseFollowUp = (text: string) => {
    if (request.current || question.trim()) return;
    if (!followUpSends) { chooseStarter(text); return; }
    setConfirmedSymbol(undefined);
    if (!replyLocally(text)) void sendQuestion(true, text, null);
  };
  const quotaEmpty = owner !== 'guest' && quota.remaining === 0;
  // Don't offer the rewrite the reader just used again (예를 들어 → 예를 들어).
  const justUsedStyle = lastAnswered ? assistantFollowUpStyleText(lastAnswered.question) : null;
  const followUpChoices = [...new Set([
    ...(answer?.followUps ?? []),
    ...(lastAnswered && (!answer?.local || answer.followUps?.length) ? ['더 쉽게 설명해 줘', '예를 들어 설명해 줘'] : []),
  ])].filter(text => !justUsedStyle || assistantFollowUpStyleText(text) !== justUsedStyle);
  const [nextQuestion, ...otherQuestions] = followUpChoices;
  const followUpButton = (text: string) => <button key={text} type="button" className={chat.suggestion}
    disabled={!!question.trim()} aria-describedby={`${id}-followup-hint`} onClick={() => chooseFollowUp(text)}>
    <span>{text}</span><ChevronRight size={16} aria-hidden="true" />
  </button>;
  const localDraft = !!assistantSmallTalk(question.trim()) || clarifiesChoice(question.trim()) || !!assistantUnsupportedPeriodReply(question.trim())
    || (guest && !!guestOfflineAnswer(question.trim()));
  const quotaLabel = quota.paused ? '잠시 멈춤' : quota.status === 'signed-out' ? (owner === 'guest' && !guestLimit && !guestQuestionUsedToday() ? '로그인 없이 1개' : '로그인 필요')
    : typeof quota.remaining === 'number' ? `오늘 ${quota.remaining}회 남음`
    : quota.status === 'checking' ? '횟수 확인 중' : '질문당 1회';
  return <div data-empty={!answers.length && !loading && !failedQuestion} className={`${chat.chat}${!answers.length && !loading && !failedQuestion ? ` ${chat.empty}` : ''}${embedded ? ` ${chat.embedded}` : ''}`}>
    <div className={chat.surface} inert={options !== null}>
    {/* A div, not <header>: inside the dialog a header element would be a second banner landmark. */}
    <div className={`${overlay.header} ${chat.chatHeader}`}>
      {(answers.length > 0 || loading || failedQuestion) && <JoobiAvatar size={36} />}
      <button type="button" className={chat.headerContext} aria-label="대화 설정" aria-describedby={`${id}-scope`} aria-haspopup="dialog" onClick={() => setOptions('context')}>
        <strong className={overlay.title}>주비</strong>
        <span id={`${id}-scope`}><span className="sr-only">질문 기본값 </span>{headerSubject} · {ASSISTANT_PERIOD_LABELS[headerSymbol === symbol ? period : lastAnswered?.period ?? period]} <ChevronDown size={13} aria-hidden="true" /></span>
      </button>
      {owner !== 'guest' && <button type="button" className={chat.historyButton} disabled={loading} aria-haspopup="dialog" onClick={() => setOptions('history')}><History size={17} aria-hidden="true" /><span>이전 대화</span></button>}
      {onClose && <OverlayCloseButton className={chat.closeChat} label={embedded ? '주비 질문창 닫기' : '질문 접기'} onClick={onClose} />}
    </div>
    {owner !== 'guest' && <ConversationSaveStatus />}
    <div className={chat.readingArea}>
    <div ref={transcript} className={chat.transcript} role="region" aria-label="주비와 나눈 대화, 위아래로 스크롤" tabIndex={0}><div ref={transcriptContent}>
    {notice}
    {!answers.length && !loading && !failedQuestion && <>
      <div className={chat.welcome}>
        <JoobiAvatar size={86} />
        <div><h3>{quotaEmpty ? '지난 답변을 다시 볼까요?' : symbol === GENERAL_SUBJECT ? '주식 이야기, 어디서 시작할까요?' : `${subject}, 어떤 점이 궁금하세요?`}</h3>
          <p>{quotaEmpty ? '이전 대화에서 궁금했던 내용을 찾아볼 수 있어요.' : '오늘 눈에 띈 종목이나 읽다가 막힌 단어를 물어보세요.'}</p></div>
      </div>
      {!quotaEmpty && !question.trim() && <div className={chat.suggestions} role="group" aria-label="질문 예시">{starters.map(text => <button type="button" key={text} className={chat.starterBubble} onClick={() => chooseStarter(text)}><span>{text}</span><CornerDownLeft size={15} strokeWidth={1.6} aria-hidden="true" /></button>)}</div>}
    </>}
    {!!answers.length && <div className={chat.thread} aria-label="주비와 나눈 대화">
      {answers.map((answer, index) => {
        const latest = index === answers.length - 1;
        const guestTerm = (answer as GuestTermTurn).guestTerm;
        const packet = answer.assistantEvidence;
        const answerName = STOCK_KR[answer.symbol] || (packet?.price?.symbol === answer.symbol ? packet.price.label : undefined) || answer.symbol;
        const industries = answer.industryFocus ?? packet?.industryFocus ?? [];
        const marketName = answer.market === 'us' ? '미국' : '한국';
        const marketSubject = industries.length ? `${marketName} ${industries.map(key => INDUSTRY_TOPICS[key].name).join('·')}` : `${marketName} 시장`;
        const subjectLabel = packet?.companyResearch?.name ?? (answer.symbol === GENERAL_SUBJECT ? marketSubject
          : answerName === answer.symbol ? answerName : `${answerName} · ${answer.symbol}`);
        const quoteDay = packet?.price?.day ?? answer.pricePreview?.day;
        const sectorOutlook = answer.symbol === GENERAL_SUBJECT && industries.length > 0 && isSectorOutlookText(answer.question) && !answer.pricePreview?.otherWindow;
        const articleOutlook = sectorOutlook && (answer.savedOutlookOpening ||
          packet?.sectorOutlook && packet.evidence.some(item => item.kind === 'article' || item.kind === 'publication'));
        // 같은 종목·같은 거래일 답이 이어지면 대상 표시를 반복하지 않는다.
        const previous = answers.slice(0, index).findLast(item => !item.local);
        const sameSubjectAsPrevious = !!previous && previous.assistantEvidence?.companyResearch?.id === packet?.companyResearch?.id
          && previous.symbol === answer.symbol && previous.market === answer.market
          && (previous.assistantEvidence?.price?.day ?? previous.pricePreview?.day) === quoteDay
          && (previous.industryFocus ?? previous.assistantEvidence?.industryFocus ?? []).join() === industries.join();
        const needsSubject = answer.symbol !== symbol || (answer.market && answer.market !== market)
          || packet?.companyResearch || packet?.price || sectorOutlook;
        return <section key={answer.historyId ?? answer.turnId} ref={latest ? latestMessage : undefined} className={chat.turn} aria-label={`${index + 1}번째 질문과 답변`}>
          <p className={chat.userMessage}><span className="sr-only">내 질문: </span>{answer.question}</p>
    <article className={chat.response}>
      <h3 ref={latest ? heading : undefined} tabIndex={-1} className="sr-only">{index + 1}번째 주비 답변</h3>
      {!answer.local && (!answer.pricePreview || sectorOutlook) && needsSubject && !sameSubjectAsPrevious && <p className={chat.answerSubject}>
        {subjectLabel}{quoteDay && !articleOutlook && <> · <time dateTime={quoteDay}>{quoteDay}</time> {sectorOutlook ? '기준' : '거래일'}</>}
      </p>}
      {guestTerm ? <GuestTermAnswer termId={guestTerm.termId} compareId={guestTerm.compareId} /> : <JoobiAnswerBody answer={answer} />}
      {answer.qualityReceipt && <AnswerFeedback receipt={answer.qualityReceipt} question={answer.question} answer={[answer.currentStatus, ...answer.keyAdvice, ...(answer.assistantInsights ?? []).map(insight => insight.text)].join('\n\n')} />}
    </article>
          {(answer.createdAt || answer.local) && <p className={chat.turnTime}>
            {answer.createdAt && <><time dateTime={answer.createdAt}>{new Date(answer.createdAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' })}</time> · </>}
            {guestTerm ? '주식사전에서 바로 찾은 설명이에요.' : answer.local ? '질문 횟수는 쓰지 않았어요.' : '당시 자료 기준'}
          </p>}
        </section>;
      })}
      {nextQuestion && !quotaEmpty && !loading && !failedQuestion && <div className={chat.followUps} role="group" aria-labelledby={`${id}-followup-title`}>
        <div className={chat.followUpLabel}><h4 id={`${id}-followup-title`}>이어서 묻기</h4><p id={`${id}-followup-hint`}>{followUpHint}</p></div>
        {followUpButton(nextQuestion)}
        {!!otherQuestions.length && <details key={`${symbol}:${market}:${period}:${answer?.turnId}`} className={chat.otherQuestions}>
          <summary className={reading.disclosure}>다른 질문 보기</summary>
          {otherQuestions.map(followUpButton)}
        </details>}
      </div>}
    </div>}
    {!loading && failedQuestion && <div ref={pendingMessage}><p className={chat.userMessage}><span className="sr-only">답변을 받지 못한 질문: </span>{failedQuestion}</p><div className={chat.assistantLabel}><JoobiAvatar mood="retry" /><p className={chat.failedNote}>{stopped ? '중단한 질문' : '이 질문의 답변을 받지 못했어요.'}</p></div></div>}
    {loading && <div ref={pendingMessage}><p className={chat.userMessage}><span className="sr-only">보낸 질문: </span>{pendingQuestion}</p><div className={`${chat.waiting}${pricePreview ? ` ${chat.waitingWithFacts}` : ''}`} role="status"><JoobiStageScene stage={stage} /><span>{JOOBI_STAGES[stage]}</span><span className={chat.dots} aria-hidden="true"><i /><i /><i /></span></div>{pricePreview && <PriceStrip preview={pricePreview} />}</div>}
    {stopped && <p className={chat.footnote} role="status">답변 기다리기를 멈췄어요. 질문을 고쳐 다시 보낼 수 있어요. 이미 보낸 질문은 이용 횟수에 포함될 수 있어요.</p>}
    </div>
    </div>
    {embedded && showLatestQuestion && <button type="button" className={chat.scrollCue} onClick={() => {
      scrollConversationTo(pendingMessage.current ?? latestMessage.current);
      transcript.current?.focus({ preventScroll: true });
    }}>최근 질문으로<ChevronDown size={15} aria-hidden="true" /></button>}
    </div>
    {quota.paused && <p className={chat.pausedNote} role="status">{AI_PAUSED_MESSAGE}</p>}
    <form onSubmit={ask} className={chat.composer}>
      <div className={chat.inputBox}>
      <label className="sr-only" htmlFor={`${id}-question`}>{answer ? '이어서 궁금한 점' : '주비에게 질문하기'}</label>
        <textarea autoComplete="off" ref={input} id={`${id}-question`} value={question} maxLength={QUESTION_LIMIT} rows={1} onChange={event => { setQuestion(event.target.value); setConfirmedSymbol(undefined); setCandidates([]); }} placeholder={loading ? '다음 질문을 적어보세요' : quotaEmpty ? '내일 다시 질문할 수 있어요' : answer ? '이어서 물어보세요' : '주비에게 물어보세요'}
          aria-describedby={owner !== 'guest' && !consent ? `${id}-consent` : undefined} onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
            event.preventDefault(); event.currentTarget.form?.requestSubmit();
          }
        }} />
        <div className={chat.inputFooter}>
          <span className={chat.remaining} aria-live="polite">{quotaLabel}</span>
          {loading ? <button key="stop" type="button" className={chat.stop} onClick={stopWaiting}>중단</button> :
            <button key="send" type="submit" className={`${chat.send} ${chat.sendIcon}`} disabled={tooShort(question.trim()) || ((quotaEmpty || quota.paused === true) && !localDraft)}
              aria-describedby={owner !== 'guest' && !consent ? `${id}-consent` : undefined}
              aria-label={owner === 'guest' && !localDraft && (guestLimit || guestQuestionUsedToday()) ? '로그인하고 질문하기' : '질문 보내기'}>
              <ArrowUp size={20} aria-hidden="true" /><span className="sr-only">물어보기</span>
            </button>}
        </div>
      </div>

      {error && <p className={chat.error} role="alert">{error}</p>}
      {owner === 'guest' && guestAge === 'asking' && !loading && <div className={chat.guestAge} role="group" aria-labelledby={`${id}-guest-age`}>
        <p id={`${id}-guest-age`}>로그인하지 않아도 하루 1개 질문에 답해 드려요. AI 답변은 만 18세 이상만 받을 수 있어 생년월일을 확인할게요. 생년월일은 확인에만 쓰고 저장하지 않아요.</p>
        <div><label className="sr-only" htmlFor={`${id}-birth`}>생년월일</label><input id={`${id}-birth`} type="date" value={birthDate} max={new Date().toISOString().slice(0, 10)} onChange={event => setBirthDate(event.target.value)} />
          <button type="button" disabled={!birthDate || tooShort(question.trim())} onClick={() => {
            if (!isAdultBirthDate(birthDate)) { setError('AI 답변은 만 18세 이상만 받을 수 있어요. 주식사전과 기본 설명은 그대로 볼 수 있어요.'); setBirthDate(''); return; }
            setGuestAge('confirmed'); setBirthDate('');
            void sendQuestion(true, undefined, confirmedSymbol, true);
          }}>확인하고 보내기</button></div>
        <p className={chat.footnote}>보내면 질문과 선택한 종목·시장·기간을 AI에 보내요. 로그인하면 하루 15번까지 물어볼 수 있어요.</p>
      </div>}
      {owner === 'guest' && guestLimit && !loading && <button type="button" className={chat.retry} onClick={() => { savePendingQuestion(question, symbol === GENERAL_SUBJECT ? undefined : symbol); window.dispatchEvent(new CustomEvent('open-login')); }}>로그인하고 이어서 묻기</button>}
      {!loading && failedQuestion && !candidates.length && <button type="button" className={chat.retry} disabled={quota.remaining === 0} onClick={() => void sendQuestion(consent, failedQuestion)}>이 질문 다시 보내기</button>}
      {!!candidates.length && <div className={chat.stockChoices} aria-label="질문의 종목 확인">{candidates.map(candidate => <button key={candidate.symbol} type="button" aria-pressed={confirmedSymbol === candidate.symbol} onClick={() => { setConfirmedSymbol(candidate.symbol); setError(`${candidate.label} (${candidate.symbol})로 확인했어요. 질문을 보내주세요.`); }}>{candidate.label} ({candidate.symbol})</button>)}</div>}
      <div className={chat.composerInfo}>
        <div className={chat.composerMeta}><p aria-label="투자 정보 이용 안내">투자 참고 정보예요. 매수·매도를 권유하거나 수익을 보장하지 않아요.</p><button type="button" id={`${id}-privacy`} aria-haspopup="dialog" onClick={() => setOptions('privacy')}>전송 안내</button></div>
        {quotaEmpty && <p role="status">오늘 질문을 모두 사용했어요. 내일 다시 물어볼 수 있어요.</p>}
        {owner !== 'guest' && !consent && <p id={`${id}-consent`}>버튼이나 Enter로 보내면 질문·최근 대화·선택 종목·헷갈리는 용어를 AI에 보내요.</p>}
      </div>
    </form>
    </div>
    {options && <ConversationOptions title={options === 'history' ? '이전 대화' : options === 'context' ? '대화 대상과 기간' : 'AI 전송·대화 보관'} onClose={() => { setConfirmClear(false); setOptions(null); }}>
      {options === 'history' ? <ConversationHistory /> : options === 'context' ? <>
      <div className={chat.settings}>
        <div><label htmlFor={`${id}-stock`}>이야기할 종목</label>
          <div className={chat.selectWrap}><select id={`${id}-stock`} value={symbol} disabled={loading} onChange={event => chooseSymbol(event.target.value)}>
            <option value={GENERAL_SUBJECT}>{`${market === 'kr' ? '한국' : '미국'} 시장에 대해 물어보기`}</option>
            {initialSymbol && !available.some(stock => stock.symbol === initialSymbol) && <option value={initialSymbol}>{stockLabel(initialSymbol)} · 지금 보고 있는 종목</option>}
            {symbol !== GENERAL_SUBJECT && symbol !== initialSymbol && !available.some(stock => stock.symbol === symbol) && <option value={symbol}>{stockLabel(symbol)}</option>}
            {available.map(stock => <option key={stock.symbol} value={stock.symbol}>{stockLabel(stock.symbol, stock.name)} ({stock.symbol})</option>)}
          </select><ChevronDown size={16} aria-hidden="true" /></div>
        </div>
        {symbol === GENERAL_SUBJECT && <div className={chat.optionField}><span id={`${id}-market`}>이야기할 시장</span><div className={chat.segments} role="group" aria-labelledby={`${id}-market`}>{(['kr', 'us'] as const).map(value => <button type="button" key={value} aria-pressed={market === value} disabled={loading} onClick={() => changeContext(GENERAL_SUBJECT, value)}>{value === 'kr' ? '한국 시장' : '미국 시장'}</button>)}</div></div>}
        <div className={chat.optionField}><span id={`${id}-period`}>주가를 비교할 기간</span><div className={chat.segments} role="group" aria-labelledby={`${id}-period`}>{ASSISTANT_PERIODS.map(value => <button type="button" key={value} aria-pressed={period === value} disabled={loading} onClick={() => changeContext(symbol, market, value)}>{ASSISTANT_PERIOD_LABELS[value]}</button>)}</div></div>
        {!!available.length && <div className={chat.optionField}><span>내 종목에서 고르기</span><div className={chat.optionStocks}>{available.map(stock => <button key={stock.symbol} type="button" disabled={loading} aria-pressed={symbol === stock.symbol} onClick={() => chooseSymbol(stock.symbol)}>{stockLabel(stock.symbol, stock.name)}{stockLabel(stock.symbol, stock.name) !== stock.symbol && <small>{stock.symbol}</small>}</button>)}</div></div>}
        <p className={chat.settingsNote}>종목·시장·기간별로 대화를 나눠요. 다른 대화를 보고 돌아와도 이 탭에서는 이어갈 수 있어요.</p>
        {!!answers.length && <div className={chat.sessionNote}>
          {confirmClear ? <div className={chat.confirmation}><p>이 화면과 작성 중인 질문을 비울까요? 계정에 저장된 기록은 이전 대화에서 삭제할 수 있어요.</p><div><button type="button" onClick={() => setConfirmClear(false)}>계속 이야기하기</button><button type="button" disabled={loading} onClick={() => { resetConversation(); setOptions(null); }}>지우고 새로 시작</button></div></div> : <button type="button" disabled={loading} onClick={() => setConfirmClear(true)}>화면 비우기</button>}
        </div>}
      </div>

      </> : <div className={chat.privacyCopy}><p>주비의 답변은 투자 이해를 돕기 위한 참고 정보예요. 특정 종목의 매수·매도나 매매 시점을 권유하지 않고, 원금이나 수익을 보장하지 않아요. AI 답변에는 오류가 있거나 자료가 늦게 반영될 수 있으니 중요한 내용은 출처와 기준 시각을 함께 확인해 주세요.</p><p>적은 질문과 최근 대화 3개, 선택한 종목·시장·기간, ‘아직 헷갈려요’로 표시한 용어를 보내요. 보유 수량·평균 매수가는 자동으로 보내지 않아요. 계좌번호·연락처는 적지 마세요. 인사나 고맙다는 말에는 AI에 보내지 않고 바로 답하며, 질문 횟수를 쓰지 않아요.</p><p>로그인한 계정에는 완료된 질문과 답변을 최대 1,000개 저장해요. 이전 대화에서 날짜별로 읽거나 개별·전체 삭제할 수 있고, 회원 탈퇴 시 삭제돼요. 삭제한 내용은 지우고 중복 저장 방지용 식별자만 탈퇴할 때까지 남겨요. 새로고침하면 같은 종목·시장·기간의 최근 대화 20개를 불러와요. 답변에는 직전 대화 3개만 보내요. 작성 중이거나 답변을 받지 못한 질문, 로그인 전 대화는 계정에 저장하지 않아요. 저장 실패 안내가 있으면 창을 닫기 전에 다시 시도해 주세요. 로그인 전에 적은 질문 하나는 로그인한 뒤 입력창에 다시 보여드리고, 자동으로 보내지 않아요. 질문 유형·응답 시간·실패 여부는 원문 없이 30일간 집계해요. 버튼 평가는 계정과 연결해 보관해요. 별도로 동의해 제공한 검수 사례만 서버에 30일간 저장해요. 답변을 기다리다 창을 닫으면 기다리기가 중단돼요.</p>{owner !== 'guest' && <SharedAnswerCases key={owner} />}</div>}
    </ConversationOptions>}
  </div>;
}

import type { AiResultMeta } from './aiResultMeta';
import type { AssistantEvidencePacket, AssistantIndustry, AssistantInsight, AssistantPeriod } from './assistantEvidence';
import type { AssistantSessionReference } from './assistantSession';
import type { JoobiPricePreview } from './joobiProgress';
import type { SavedReportedMove } from './joobiCitation';
import type { OutlookOpening } from './joobiOutlookOpening';

export const ASSISTANT_SOURCE_NOTE = '표시한 출처에서 자료의 시점과 범위를 확인할 수 있어요.';

export interface ConversationAnswer {
  historyId?: string;
  createdAt?: string;
  savedSources?: { title: string; url: string }[];
  savedReportedMove?: SavedReportedMove;
  savedOtherReportedMove?: SavedReportedMove;
  savedOutlookOpening?: OutlookOpening;
  savedOutlookDetails?: OutlookOpening[];
  outlookDetailQuestion?: string;
  qualityReceipt?: string;
  /** AI에 보내지 않고 화면에서 바로 답한 인사·감사. 다음 질문의 대화 맥락으로 보내지 않는다. */
  local?: boolean;
  /** 설명보다 먼저 보여준 등락률. 답변 맨 위에 그대로 남긴다. */
  pricePreview?: JoobiPricePreview;
  turnId: number; question: string; symbol: string; market?: 'kr' | 'us'; period?: AssistantPeriod; currentStatus: string; keyAdvice: string[];
  conclusion: { desc: string }; _meta?: AiResultMeta; assistantEvidence?: AssistantEvidencePacket;
  assistantInsights?: AssistantInsight[]; followUps?: string[];
  sessionReference?: AssistantSessionReference;
  industryFocus?: AssistantIndustry[];
}
export interface Conversation { question: string; answers: ConversationAnswer[] }
export const EMPTY_CONVERSATION: Conversation = { question: '', answers: [] };
export const CONVERSATION_TURN_LIMIT = 20;

export interface ConversationContext { symbol: string; market: 'kr' | 'us'; period: AssistantPeriod }
export function parseConversationContext(key: string): ConversationContext | null {
  const match = /^([^:\s]{1,40}):(kr|us):(1d|5d|1m)$/.exec(key);
  return match ? { symbol: match[1], market: match[2] as 'kr' | 'us', period: match[3] as AssistantPeriod } : null;
}

/** Owned by one keyed account provider, never a server singleton or durable browser storage. */
export function createConversationStore() {
  const threads = new Map<string, Conversation>();
  const activity = new Set<string>();
  const cleared = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(listener => listener());
  const touch = (key: string) => { activity.delete(key); activity.add(key); };
  return {
    get: (key: string) => threads.get(key) ?? EMPTY_CONVERSATION,
    recentContext(symbol?: string) {
      return [...activity].reverse().find(key => !symbol || parseConversationContext(key)?.symbol === symbol);
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    copyDraft(from: string, to: string) {
      const draft = threads.get(from)?.question ?? '';
      const target = threads.get(to) ?? EMPTY_CONVERSATION;
      if (from === to || !draft || target.question) return;
      threads.set(to, { ...target, question: draft }); touch(to); emit();
    },
    update(key: string, change: (previous: Conversation) => Conversation) {
      const next = change(threads.get(key) ?? EMPTY_CONVERSATION);
      threads.set(key, { question: next.question.slice(0, 600), answers: next.answers.slice(-CONVERSATION_TURN_LIMIT) });
      if (next.answers.length || next.question || cleared.has(key)) touch(key);
      else activity.delete(key);
      emit();
    },
    restore(key: string, answers: ConversationAnswer[]) {
      if (cleared.has(key)) return;
      const current = threads.get(key) ?? EMPTY_CONVERSATION;
      const merged = new Map<string | number, ConversationAnswer>();
      // Previously hydrated turns can be replaced by an authoritative read. Preserve in-tab changes.
      for (const a of [...answers, ...(activity.has(key) ? current.answers : [])]) merged.set(a.historyId ?? a.turnId, a);
      const ordered = [...merged.values()].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
      threads.set(key, { ...current, answers: ordered.slice(-CONVERSATION_TURN_LIMIT) }); emit();
    },
    removeStored(id?: string) {
      for (const [key, c] of threads) {
        const answers = id ? c.answers.filter(a => a.historyId !== id) : [];
        threads.set(key, { ...c, answers });
        if (!answers.length && !c.question && !cleared.has(key)) activity.delete(key);
      }
      emit();
    },
    clear(key?: string) {
      if (key === undefined) { threads.clear(); activity.clear(); cleared.clear(); }
      else { threads.delete(key); cleared.add(key); touch(key); }
      emit();
    },
  };
}
export type ConversationStore = ReturnType<typeof createConversationStore>;

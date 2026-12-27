'use client';

import { requirePortfolioWriteAccess } from '@/lib/portfolioWriteAccess';

import appUI from '../ui/AppUI.module.css';

import { useShallow } from 'zustand/react/shallow';

import { useState, useRef } from 'react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useModalViewport } from '@/hooks/useModalViewport';
import { formatKrw, resolveUsdKrwState } from '@/utils/koreanNumber';
import { usePortfolioStore } from '@/store/portfolioStore';
import { STOCK_KR, BROKER_LABELS, BROKER_ORDER } from '@/config/constants';
import type { StockNote, Broker, StockItem } from '@/config/constants';
import { createNoteDate } from '@/utils/noteId';
import { stockEditError } from '@/utils/stockEditValidation';
import { getStockCurrency } from '@/utils/stockCurrency';
import { editPosition } from '@/utils/stockEditPosition';

// 메모 감정 태그 (InvestmentNotes와 동일 세트 사용)
const MEMO_TAGS = [
  { emoji: '🤔', label: '분석 후' },
  { emoji: '😤', label: '충동' },
  { emoji: '🎯', label: '목표 달성' },
  { emoji: '📰', label: '뉴스 보고' },
  { emoji: '💡', label: '인사이트' },
];

export default function EditStockModal() {
  const stocks = usePortfolioStore(state => state.stocks);
  const editingCat = usePortfolioStore(state => state.editingCat);
  const editingIdx = usePortfolioStore(state => state.editingIdx);
  const isOpen = editingCat !== '' && editingIdx >= 0;
  const stock = isOpen ? stocks[editingCat as keyof typeof stocks]?.[editingIdx] : null;

  if (!isOpen || !stock) return null;

  return (
    <EditStockModalContent
      key={`${editingCat}:${editingIdx}:${stock.symbol}`}
      initialStock={stock}
    />
  );
}

function EditStockModalContent({ initialStock }: { initialStock: StockItem }) {
  const {
    stocks, editingCat, editingIdx,
    setEditingCat, setEditingIdx, updateStock,
    macroData,
  } = usePortfolioStore(useShallow(state => ({
    stocks: state.stocks,
    editingCat: state.editingCat,
    editingIdx: state.editingIdx,
    setEditingCat: state.setEditingCat,
    setEditingIdx: state.setEditingIdx,
    updateStock: state.updateStock,
    macroData: state.macroData,
  })));

  // 현재 USD/KRW 환율 (macroData에서) — 입력 칸의 예시·'현재 환율로' 버튼에만 쓴다. 빈 칸을 채우지 않는다.
  const fxState = resolveUsdKrwState(macroData);
  const currentUsdKrw = Math.round(fxState.rate);
  const currentRateText = formatKrw(currentUsdKrw, { prefix: false, suffix: '원', short: false });

  // 편집 대상을 key로 remount해 파생 상태를 effect 없이 한 번만 초기화한다.
  const [draftCategory,setDraftCategory] = useState(() => usePortfolioStore.getState().editingOpenAs ?? editingCat);
  const [validationError,setValidationError] = useState('');
  const [avgCost, setAvgCost] = useState(() => initialStock.avgCost ? String(initialStock.avgCost) : '');
  const [shares, setShares] = useState(() => initialStock.shares ? String(initialStock.shares) : '');
  // 수량은 1주 단위가 기본이고, 소수점 거래로 산 경우에만 켠다(2026-12-15 사용자 결정). 이미 소수 수량이면 켜진 채로 연다.
  // 예전에는 칸의 증감 단위가 0.0001이라 화살표를 누르면 3153.9999처럼 바뀌었다.
  const [fractionalShares, setFractionalShares] = useState(() => !Number.isInteger(Number(initialStock.shares || 0)));
  const [targetReturn, setTargetReturn] = useState(() => initialStock.targetReturn ? String(initialStock.targetReturn) : '');
  const [targetProfitUSD, setTargetProfitUSD] = useState(() => initialStock.targetProfitUSD ? String(initialStock.targetProfitUSD) : '');
  const [targetProfitKRW, setTargetProfitKRW] = useState(() => initialStock.targetProfitKRW ? String(initialStock.targetProfitKRW) : '');
  const [targetSell, setTargetSell] = useState(() => initialStock.targetSell ? String(initialStock.targetSell) : '');
  const [stopLoss, setStopLoss] = useState(() => initialStock.stopLoss ? String(initialStock.stopLoss) : '');
  const [stopLossPct, setStopLossPct] = useState(() => initialStock.stopLossPct ? String(initialStock.stopLossPct) : '');
  const [buyZones, setBuyZones] = useState(() => initialStock.buyZones ? initialStock.buyZones.join(',') : '');
  const [weight, setWeight] = useState(() => initialStock.weight ? String(initialStock.weight) : '');
  const [buyBelow, setBuyBelow] = useState(() => initialStock.buyBelow ? String(initialStock.buyBelow) : '');
  // 비어 있던 매수 환율은 비워 둔다. 현재 환율로 미리 채우면 저장만 해도 과거 환율이 생긴다.
  const [purchaseRate, setPurchaseRate] = useState(() => (
    initialStock.purchaseRate ? String(initialStock.purchaseRate) : ''
  ));
  const [broker, setBroker] = useState<Broker | ''>(() => (initialStock.broker as Broker) || '');
  const [addBuyPrice, setAddBuyPrice] = useState('');
  const [addBuyShares, setAddBuyShares] = useState('');
  const [addBuyRate, setAddBuyRate] = useState('');
  const [mode, setMode] = useState<'basic' | 'detail'>('basic');
  const [saved, setSaved] = useState(false);

  // 메모 프롬프트 상태 (저장 직후 변경 감지 시 활성화)
  const [memoContext, setMemoContext] = useState<string | null>(null);
  const [memoText, setMemoText] = useState('');
  const [memoEmoji, setMemoEmoji] = useState('🤔');
  const [pendingSaveContext, setPendingSaveContext] = useState<{ cat: 'investing' | 'watching' | 'sold'; idx: number } | null>(null);

  const stock = editingCat !== '' && editingIdx >= 0
    ? stocks[editingCat as keyof typeof stocks]?.[editingIdx]
    : null;
  const kr = stock ? (STOCK_KR[stock.symbol] || stock.symbol) : '';
  const isKR = stock ? getStockCurrency(stock.symbol, stock.currency) === 'KRW' : false;
  const unit = isKR ? '₩' : '$';

  const dialogRef = useRef<HTMLDivElement>(null);
  useModalViewport(true, dialogRef);

  const close = () => {
    setEditingCat('');
    setEditingIdx(-1);
  };

  useFocusTrap(true, dialogRef, close);

  // 분수주(0.5234주) 지원 — parseFloat. 평균 환율은 금액 가중(stockEditPosition.ts 설명 참고).
  // 미리보기와 저장이 같은 계산을 쓰도록 한 곳에서 만든다.
  const position = editPosition({ avgCost, shares, purchaseRate, addBuyPrice, addBuyShares, addBuyRate, usdCost: !isKR });
  const addPriceNum = parseFloat(addBuyPrice) || 0;
  const addSharesNum = parseFloat(addBuyShares) || 0;

  const save = () => {
    if (!editingCat || editingIdx < 0 || !stock) return;
    if (!stock.demo && !requirePortfolioWriteAccess()) return;

    const error = stockEditError({avgCost,shares,purchaseRate,targetReturn,targetProfitUSD,targetProfitKRW,targetSell,stopLoss,stopLossPct,weight,buyBelow,addBuyPrice,addBuyShares,addBuyRate,buyZones})
      || (!fractionalShares && [shares, addBuyShares].some(value => value.trim() !== '' && !Number.isInteger(Number(value)))
        ? "수량에 소수점이 있어요. 소수점 거래로 샀다면 '소수점 수량'을 켜 주세요." : '');
    if (error) { setValidationError(error); return; }
    if (position.error) { setValidationError(position.error); return; }
    setValidationError('');
    const finalAvgCost = position.avgCost;
    const finalShares = position.shares;
    // undefined = 입력하지 않은 매수 환율. 빈 값 그대로 저장한다(한국 종목은 환율이 없다).
    const finalPurchaseRate = position.purchaseRate;

    if (![finalAvgCost,finalShares,finalPurchaseRate ?? 0,finalAvgCost*finalShares].every(Number.isFinite)) {
      setValidationError('입력한 금액과 수량이 너무 커요. 값을 확인해주세요.'); return;
    }
    const data: Record<string, unknown> = {
      avgCost: finalAvgCost,
      shares: finalShares,
      targetReturn: parseFloat(targetReturn) || 0,
      targetProfitUSD: parseFloat(targetProfitUSD) || 0,
      targetProfitKRW: parseFloat(targetProfitKRW) || 0,
      purchaseRate: finalPurchaseRate,
      broker: broker || undefined,  // 미지정은 undefined로 저장 (스토어 정리)
    };

    if (draftCategory === 'investing') {
      data.targetSell = parseFloat(targetSell) || 0;
      data.stopLoss = parseFloat(stopLoss) || 0;
      data.stopLossPct = parseFloat(stopLossPct) || 0;
      data.buyZones = buyZones.split(',').map(Number).filter(n => n > 0);
      data.weight = parseInt(weight) || 0;
    } else if (draftCategory === 'watching') {
      data.buyBelow = parseFloat(buyBelow) || 0;
    }

    const catKey = editingCat as 'investing' | 'watching' | 'sold';
    updateStock(catKey, editingIdx, data, draftCategory !== catKey ? draftCategory as typeof catKey : undefined);
    if (usePortfolioStore.getState().editingCat === '' || draftCategory !== catKey) { close(); return; }
    setSaved(true);

    // 변경 감지: 메모 프롬프트 트리거
    const sharesDelta = finalShares - (stock.shares || 0);
    const avgCostChanged = Math.abs(finalAvgCost - (stock.avgCost || 0)) > 0.01;
    const isFirstBuy = (stock.notes || []).length === 0
      && (stock.shares || 0) === 0
      && finalShares > 0
      && editingCat === 'investing';
    let context: string | null = null;

    if (isFirstBuy) {
      context = '첫 매수';
    } else if (addPriceNum > 0 && addSharesNum > 0) {
      context = `${addSharesNum}주 추가 매수`;
    } else if (sharesDelta !== 0) {
      context = sharesDelta > 0 ? `+${sharesDelta}주 매수` : `${Math.abs(sharesDelta)}주 매도`;
    } else if (avgCostChanged) {
      context = '평단 수정';
    }

    if (context) {
      setMemoContext(context);
      setMemoText('');
      setMemoEmoji('🤔');
      setPendingSaveContext({ cat: catKey, idx: editingIdx });
      // 메모 입력 대기 — close 안 함
    } else {
      setTimeout(() => close(), 600);
    }
  };

  // 메모 저장 (스킵/작성 공통)
  const saveMemoAndClose = (noteText?: string) => {
    if (!pendingSaveContext) {
      close();
      return;
    }
    const { cat, idx } = pendingSaveContext;
    // 정합성 결함 M3-data 수정 — updateStock의 자동 카테고리 이동(watching↔investing) 후
    // idx가 무효해질 수 있음. 원래 stock의 symbol로 재조회해 잘못된 종목에 메모 붙는 사고 방지.
    let currentStock = stocks[cat]?.[idx];
    let actualCat = cat;
    let actualIdx = idx;
    const targetSymbol = stock?.symbol;
    if ((!currentStock || currentStock.symbol !== targetSymbol) && targetSymbol) {
      for (const c of ['investing', 'watching', 'sold'] as const) {
        const i = stocks[c].findIndex(s => s.symbol === targetSymbol);
        if (i >= 0) {
          currentStock = stocks[c][i];
          actualCat = c;
          actualIdx = i;
          break;
        }
      }
    }
    if (noteText && noteText.trim() && currentStock) {
      const newNote: StockNote = {
        text: `[${memoContext}] ${noteText.trim()}`,
        emoji: memoEmoji,
        date: createNoteDate(),
      };
      const updated = [...(currentStock.notes || []), newNote];
      updateStock(actualCat, actualIdx, { notes: updated });
    }
    setMemoContext(null);
    setPendingSaveContext(null);
    close();
  };

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black/20 z-[80] backdrop-blur-xs" onClick={close} />

      {/* Modal — desktop: center, mobile: bottom sheet */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="edit-stock-modal"
        style={{
          position: 'fixed',
          left: 16, right: 16,
          maxWidth: 480, margin: '0 auto',
          background: 'var(--surface, #FFFFFF)',
          zIndex: 90,
          boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
          overflow: 'hidden',
          display: 'flex', flexDirection: 'column',
        }}
        role="dialog"
        aria-modal="true"
        aria-label={`${kr} 설정`}
      >
        <style>{`
          .edit-stock-modal {
            bottom: var(--modal-viewport-bottom, 0px);
            border-radius: 20px 20px 0 0;
            max-height: calc(var(--modal-viewport-height, 100dvh) - 16px);
          }
          @media (min-width: 769px) {
            .edit-stock-modal {
              top: 50%; bottom: auto;
              transform: translateY(-50%);
              border-radius: 20px;
              max-height: calc(100dvh - 32px);
            }
          }
        `}</style>
        {/* Header */}
        <div style={{ padding: '24px 24px 16px', flexShrink: 0, borderBottom: '1px solid var(--border-light, #F2F4F6)' }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary, #191F28)' }}>
            {kr} 설정
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary, #8B95A1)', marginTop: 2 }}>
            {draftCategory === 'watching' ? '목표 매수가를 설정하세요' : '매수 정보와 목표가를 설정하세요'}
          </div>
          {/* 기본/상세 탭 — 관심종목에서는 숨김 */}
          {draftCategory !== 'watching' && (
            <div className="flex" style={{ gap: 4, marginTop: 12 }}>
              {(['basic', 'detail'] as const).map(m => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={appUI.secondaryButton}
                  aria-pressed={mode === m}
                >
                  {m === 'basic' ? '기본' : '상세'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ padding: '16px 24px', minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
          {/* Category selector */}
          <div style={{ marginBottom: 16 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>분류</label>
            <div style={{ display: 'flex', gap: 8 }}>
              {([
                { id: 'investing', label: '투자 중' },
                { id: 'watching', label: '관심 종목' },
                { id: 'sold', label: '매도 완료' },
              ] as const).map(cat => (
                <button className={appUI.primaryButton}
                  key={cat.id}
                  onClick={() => setDraftCategory(cat.id)}
                  style={{ flex: 1, color: draftCategory === cat.id ? 'var(--pill-active-fg)' : 'var(--text-secondary)', background: draftCategory === cat.id ? 'var(--pill-active-bg)' : 'var(--bg-subtle)', border: '1px solid transparent' }}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* 관심종목: buyBelow만 노출 */}
          {draftCategory === 'watching' && (
            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>
                목표 매수가 ({unit})
                <span style={{ fontWeight: 400, color: 'var(--text-tertiary, #B0B8C1)' }}> — 이 가격 이하면 알림</span>
              </label>
              <input className={appUI.field} type="number" step="0.01" value={buyBelow} onChange={(e) => setBuyBelow(e.target.value)} placeholder="0.00"
                style={{ width: '100%', boxSizing: 'border-box' }} />
              <div style={{ fontSize: 12, color: 'var(--text-tertiary, #B0B8C1)', marginTop: 8, lineHeight: 1.6 }}>
                💡 관심만 등록할 경우 비워두세요. 실제 매수 후엔 &quot;투자 중&quot;으로 이동하세요.
              </div>
            </div>
          )}

          {/* 투자 중 / 매도 완료: 평균 매수 단가 + 수량 + 환율 */}
          {draftCategory !== 'watching' && (<>
          <div className="edit-purchase-fields" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 4 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>평균 매수 단가 ({unit}) <span style={{ fontWeight: 400, color: 'var(--text-tertiary, #B0B8C1)' }}>— 종목을 산 가격</span></label>
              <input className={appUI.field} aria-label={`평균 매수 단가 (${unit})`} type="number" step="0.01" value={avgCost} onChange={(e) => setAvgCost(e.target.value)} placeholder="0.00"
                style={{ width: '100%', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>보유 수량 (주) <span style={{ fontWeight: 400, color: 'var(--text-tertiary, #B0B8C1)' }}>— 갖고 있는 주식 수</span></label>
              <input className={appUI.field} aria-label="보유 수량 (주)" type="number" min="0" step={fractionalShares ? '0.0001' : '1'} inputMode={fractionalShares ? 'decimal' : 'numeric'}
                value={shares} onChange={(e) => setShares(e.target.value)} placeholder="0"
                style={{ width: '100%', boxSizing: 'border-box' }} />
            </div>
          </div>
          {/* 두 입력칸 아래 한 줄로 둔다. 수량 칸 안에 두면 단가 칸과 높이가 어긋난다(2026-12-23). */}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 8, fontSize: 13, color: 'var(--text-secondary, #4E5968)', cursor: 'pointer' }}>
            <input type="checkbox" checked={fractionalShares} onChange={(e) => setFractionalShares(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--brand-fill)' }} />
            <span>소수점 수량 <span style={{ color: 'var(--text-tertiary, #8B95A1)' }}>(소수점 거래로 산 경우)</span></span>
          </label>

          {/* 증권사 선택 (선택) — Phase B-1. 한국 증권사 15개 + 기타 */}
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>
              🏦 증권사 <span style={{ fontWeight: 400, color: 'var(--text-tertiary, #B0B8C1)' }}>— 선택사항. 비워두면 미지정</span>
            </label>
            <select className={appUI.field}
              aria-label="증권사"
              value={broker}
              onChange={(e) => setBroker(e.target.value as Broker | '')}
              style={{ width: '100%', boxSizing: 'border-box' }}
            >
              <option value="">미지정</option>
              {BROKER_ORDER.map(b => (
                <option key={b} value={b}>{BROKER_LABELS[b]}</option>
              ))}
            </select>
          </div>

          {/* 매수 환율 — 환차익 추적 */}
          {!isKR && (
            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>
                매수 시 환율 (USD/KRW)
                <span style={{ fontWeight: 400, color: 'var(--text-tertiary, #B0B8C1)' }}> — 살 때 달러 환율 (환차익 계산용)</span>
              </label>
              <div style={{ position: 'relative' }}>
                <input className={appUI.field}
                  aria-label="매수 시 환율 (USD/KRW)"
                  aria-describedby="edit-purchase-rate-hint"
                  type="number"
                  value={purchaseRate}
                  onChange={(e) => setPurchaseRate(e.target.value)}
                  placeholder={fxState.stale ? '살 때 환율' : `예: ${currentUsdKrw}`}
                  style={{ width: '100%', boxSizing: 'border-box', paddingRight: fxState.stale ? undefined : 96 }}
                />
                {!fxState.stale && purchaseRate !== String(currentUsdKrw) && (
                  <button type="button" className={appUI.textButton}
                    onClick={() => setPurchaseRate(String(currentUsdKrw))}
                    style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)' }}
                  >현재 환율로</button>
                )}
              </div>
              <div id="edit-purchase-rate-hint" style={{ fontSize: 11, color: 'var(--text-tertiary, #B0B8C1)', marginTop: 4, lineHeight: 1.6 }}>
                {fxState.stale ? '지금 환율을 확인하지 못했어요. ' : `현재 환율 ${currentRateText} · `}
                비워 두면 원화 손익 대신 달러 기준 손익을 보여드려요.
              </div>
            </div>
          )}
          </>)}

          {mode === 'detail' && draftCategory !== 'watching' && (<>

          {/* ── 목표 수익 알림 ── */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #191F28)', marginBottom: 8 }}>
              📈 목표 수익 알림
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 10 }}>
              설정한 조건 중 하나라도 달성하면 이메일로 알림을 보내드려요
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 5 }}>
                  수익률 달성 <span style={{ fontWeight: 400 }}>(%)</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <input className={appUI.field} type="number" value={targetReturn} onChange={(e) => setTargetReturn(e.target.value)} placeholder="10"
                    style={{ width: '100%', boxSizing: 'border-box' }} />
                  <span style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'var(--text-tertiary, #B0B8C1)', pointerEvents: 'none' }}>%</span>
                </div>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 5 }}>
                  목표가 달성 <span style={{ fontWeight: 400 }}>({unit})</span>
                </label>
                <input className={appUI.field} type="number" step="0.01" value={targetSell} onChange={(e) => setTargetSell(e.target.value)} placeholder="0.00"
                  style={{ width: '100%', boxSizing: 'border-box' }} />
              </div>
              {!isKR && (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 5 }}>
                    수익금 달성 <span style={{ fontWeight: 400 }}>($)</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input className={appUI.field} type="number" step="0.01" value={targetProfitUSD} onChange={(e) => setTargetProfitUSD(e.target.value)} placeholder="500"
                      style={{ width: '100%', boxSizing: 'border-box' }} />
                    <span style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'var(--text-tertiary, #B0B8C1)', pointerEvents: 'none' }}>$</span>
                  </div>
                </div>
              )}
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 5 }}>
                  수익금 달성 <span style={{ fontWeight: 400 }}>(₩)</span>
                </label>
                <div style={{ position: 'relative' }}>
                  <input className={appUI.field} type="number" value={targetProfitKRW} onChange={(e) => setTargetProfitKRW(e.target.value)} placeholder="1000000"
                    style={{ width: '100%', boxSizing: 'border-box' }} />
                  <span style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'var(--text-tertiary, #B0B8C1)', pointerEvents: 'none' }}>₩</span>
                </div>
              </div>
            </div>
          </div>

          {/* Category-specific fields */}
          {draftCategory === 'investing' && (
            <>
              {/* ── 손절 기준 ── */}
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #191F28)', marginBottom: 8 }}>
                  🛡️ 손절 기준 알림
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 5 }}>
                      손절가 <span style={{ fontWeight: 400 }}>({unit})</span>
                    </label>
                    <input className={appUI.field} type="number" step="0.01" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} placeholder="0.00"
                      style={{ width: '100%', boxSizing: 'border-box' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 5 }}>
                      손절률 <span style={{ fontWeight: 400 }}>(%)</span>
                    </label>
                    <div style={{ position: 'relative' }}>
                      <span style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', fontSize: 14, color: '#EF4452', fontWeight: 700, pointerEvents: 'none' }}>-</span>
                      <input className={appUI.field} type="number" value={stopLossPct} onChange={(e) => setStopLossPct(e.target.value)} placeholder="10"
                        style={{ width: '100%', boxSizing: 'border-box' }} />
                      <span style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'var(--text-tertiary, #B0B8C1)', pointerEvents: 'none' }}>%</span>
                    </div>
                  </div>
                </div>
              </div>
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>매수 구간 (쉼표 구분)</label>
                <input className={appUI.field} type="text" value={buyZones} onChange={(e) => setBuyZones(e.target.value)} placeholder="430, 404, 380"
                  style={{ width: '100%', boxSizing: 'border-box' }} />
              </div>
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary, #4E5968)', display: 'block', marginBottom: 6 }}>비중 (%)</label>
                <input className={appUI.field} type="number" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="0"
                  style={{ width: '100%', boxSizing: 'border-box' }} />
              </div>

              {/* 추가 매수 */}
              <div style={{ paddingTop: 16, borderTop: '1px solid var(--border-light, #F2F4F6)' }}>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: 'var(--text-primary, #191F28)' }}>추가 매수 기록</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 8 }}>
                  <div>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 4 }}>매수가 ({unit})</label>
                    <input className={appUI.field} type="number" step="0.01" value={addBuyPrice} onChange={e => setAddBuyPrice(e.target.value)} placeholder="0.00"
                      style={{ width: '100%', boxSizing: 'border-box' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 4 }}>수량</label>
                    <input className={appUI.field} type="number" min="0" step={fractionalShares ? '0.0001' : '1'} inputMode={fractionalShares ? 'decimal' : 'numeric'} value={addBuyShares} onChange={e => setAddBuyShares(e.target.value)} placeholder="0"
                      style={{ width: '100%', boxSizing: 'border-box' }} />
                  </div>
                </div>
                {!isKR && (
                  <div style={{ marginBottom: 8 }}>
                    <label style={{ fontSize: 12, color: 'var(--text-secondary, #8B95A1)', display: 'block', marginBottom: 4 }}>추가 매수 시 환율 (USD/KRW)</label>
                    <div style={{ position: 'relative' }}>
                      <input className={appUI.field} type="number" aria-label="추가 매수 시 환율 (USD/KRW)" value={addBuyRate} onChange={e => setAddBuyRate(e.target.value)}
                        placeholder={fxState.stale ? '살 때 환율' : `예: ${currentUsdKrw}`}
                        style={{ width: '100%', boxSizing: 'border-box', paddingRight: fxState.stale ? undefined : 96 }} />
                      {!fxState.stale && addBuyRate !== String(currentUsdKrw) && (
                        <button type="button" className={appUI.textButton}
                          onClick={() => setAddBuyRate(String(currentUsdKrw))}
                          style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)' }}
                        >현재 환율로</button>
                      )}
                    </div>
                  </div>
                )}
                {position.added && (
                  <div role="status" style={{ fontSize: 12, color: '#3182F6', marginTop: 4, lineHeight: 1.6 }}>
                    {position.error ? position.error : <>
                      → 새 평균단가: {unit}{position.avgCost.toLocaleString('ko-KR', { maximumFractionDigits: isKR ? 0 : 2, minimumFractionDigits: isKR ? 0 : 2 })} / 총 {position.shares.toLocaleString('ko-KR', { maximumFractionDigits: 8 })}주
                      {position.rateNote === 'weighted' && position.purchaseRate !== undefined
                        && ` / 평균환율 ${formatKrw(position.purchaseRate, { prefix: false, suffix: '원', short: false, maximumFractionDigits: 2 })} (산 금액 기준)`}
                      {position.rateNote === 'first-buy' && (position.purchaseRate !== undefined
                        ? ` / 매수 환율 ${formatKrw(position.purchaseRate, { prefix: false, suffix: '원', short: false, maximumFractionDigits: 2 })}`
                        : ' / 매수 환율은 비워 둬요')}
                      {position.rateNote === 'old-rate-missing' && ' / 기존 매수 환율이 비어 있어 평균 환율은 비워 둬요'}
                    </>}
                  </div>
                )}
              </div>
            </>
          )}

          </>)}
          {mode === 'basic' && draftCategory !== 'watching' && (
            <div style={{ fontSize: 12, color: 'var(--text-tertiary, #B0B8C1)', textAlign: 'center', padding: '8px 0', lineHeight: 1.6 }}>
              <span aria-hidden="true">💡 </span>&quot;상세&quot; 탭에서 목표 수익률, 손절가 등을 <span className="reading-phrase">설정할 수 있어요</span>
            </div>
          )}

        {/* Memo prompt — 저장 후 변경 감지 시 노출 */}
        {memoContext && (
          <div
            role="region"
            aria-label="투자 메모 남기기"
            style={{
              padding: '18px 24px',
              borderTop: '1px solid var(--border-light, #F2F4F6)',
              background: 'var(--color-info-bg, rgba(49,130,246,0.06))',
              animation: 'memo-slide-in 0.3s ease-out',
            }}
          >
            <style>{`
              @keyframes memo-slide-in {
                from { opacity: 0; transform: translateY(-8px); }
                to   { opacity: 1; transform: translateY(0); }
              }
            `}</style>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <span style={{ fontSize: 15 }}>{memoContext === '첫 매수' ? '🌱' : '✅'}</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #191F28)' }}>
                {memoContext === '첫 매수'
                  ? '저장 완료 · 왜 처음 사셨나요?'
                  : '저장 완료 · 왜 이 결정을 했나요?'}
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-tertiary, #B0B8C1)', marginBottom: 12, lineHeight: 1.5 }}>
              {memoContext === '첫 매수'
                ? '크게 오르거나 떨어진 날과 1년 뒤에 주비가 다시 보여드릴게요. 한 줄이면 충분해요.'
                : `한 줄만 남겨도 나중에 복기에 큰 도움이 돼요 (${memoContext})`}
            </div>

            {/* 감정 태그 */}
            <div style={{ display: 'flex', gap: 4, marginBottom: 10, flexWrap: 'wrap' }}>
              {MEMO_TAGS.map(tag => {
                const active = memoEmoji === tag.emoji;
                return (
                  <button className={appUI.secondaryButton}
                    aria-pressed={active}
                    key={tag.emoji}
                    onClick={() => setMemoEmoji(tag.emoji)}
                  >
                    {tag.emoji} {tag.label}
                  </button>
                );
              })}
            </div>

            {/* 메모 입력 */}
            <textarea className={appUI.field}
              value={memoText}
              onChange={e => setMemoText(e.target.value)}
              placeholder={memoContext === '첫 매수'
                ? '예: AI 가속화 트렌드 베팅 · 실적 가속화 + 가이던스 상향 · 장기 보유 의도'
                : '예: 실적 발표 전 분할 매수 · 목표가 도달해서 일부 익절 · 뉴스 보고 추가매수'}
              autoFocus
              style={{ width: '100%', minHeight: 60, resize: 'vertical', boxSizing: 'border-box' }}
            />

            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className={appUI.secondaryButton}
                onClick={() => saveMemoAndClose()}
                style={{ flex: 1 }}
              >
                다음에
              </button>
              <button className={appUI.primaryButton}
                onClick={() => saveMemoAndClose(memoText)}
                disabled={!memoText.trim()}
                style={{ flex: 2, color: 'var(--text-inverse)', background: memoText.trim() ? 'var(--color-info, #3182F6)' : 'var(--text-tertiary, #B0B8C1)', border: 'none' }}
              >
                메모 남기기
              </button>
            </div>
          </div>
        )}

        </div>

        {validationError && <p role="alert" style={{padding:'12px 20px',fontSize:13,color:'var(--color-loss)'}}>{validationError}</p>}
        {/* Footer */}
        <div style={{ padding: '16px 24px', flexShrink: 0, paddingBottom: 'calc(16px + env(safe-area-inset-bottom, 0px))', borderTop: '1px solid var(--border-light, #F2F4F6)', background: 'var(--bg-subtle, #F9FAFB)', display: 'flex', gap: 12 }}>
          <button className={appUI.secondaryButton} onClick={close}
            style={{ flex: 1 }}>
            취소
          </button>
          <button className={appUI.primaryButton} onClick={save}
            disabled={saved}
            style={{ flex: 1 }}>
            {saved ? '저장됨 ✓' : '저장'}
          </button>
        </div>
      </div>
    </>
  );
}

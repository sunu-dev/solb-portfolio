import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import DictionaryScenarioStage from '@/components/learning/DictionaryScenarioStage';
import {FINANCIAL_TERMS} from '@/lib/financialTerms';
import {dictionaryScene,DICTIONARY_SCENES,sceneBar,sceneUnit} from '@/lib/dictionaryScenes';
/** 모든 값이 있는 장면의 값. 계산하지 않는 값('-')이 섞이면 시험이 멈춘다. */
const numbers=(id:string)=>DICTIONARY_SCENES[id].frames.map(frame=>frame.values.map(value=>{if(value===null)throw new Error(`${id}: 빈 값`);return value;}));
describe('dictionary interactive explanations',()=>{
 it('covers every published term with an interactive explanation',()=>{
 const native=new Set(['stock','return','chart-volume','etf','fund']);
 expect(FINANCIAL_TERMS.filter(term=>!native.has(term.id)&&!dictionaryScene(term)).map(term=>term.id)).toEqual([]);
 for(const term of FINANCIAL_TERMS){const scene=dictionaryScene(term);if(!scene)continue;expect(scene.frames.length).toBeGreaterThan(1);for(const frame of scene.frames){expect(frame.labels.length).toBe(frame.values.length);expect(frame.values.every(value=>value===null||Number.isFinite(value))).toBe(true);expect(frame.note.length).toBeGreaterThan(0);}}
 });
 it('preserves value through split and reverse split',()=>{
 for(const id of ['stock-split','reverse-split'])for(const [price,count,total] of numbers(id)){expect(price*count).toBe(10);expect(total).toBe(10);}
 });
 it('does not present distribution cash as extra total wealth',()=>{
 const [before,after]=numbers('distribution');
 for(const [fund,cash,total] of [before,after])expect(fund+cash).toBe(total);
 expect(after[2]).toBe(before[2]);
 });
});
describe('stock-assistant essentials (2026-12-08)',()=>{
 it('has the issuance, order, market-rule and disclosure terms beginners meet',()=>{
  const ids=new Set(FINANCIAL_TERMS.map(term=>term.id));
  for(const id of ['warrant','bond-with-warrant','convertible-bond','refixing','market-order','limit-order','quote','price-limit','circuit-breaker','vi','call-auction','short-sale','margin','settlement','market-cap','eps','pbr','roe','paid-in-increase','bonus-issue','buyback','disclosure','ex-dividend','ipo','trading-halt','investment-warning','extended-hours','day-market','etn','adr','preferred-stock'])expect(ids.has(id),id).toBe(true);
 });
 it('links each related term to a real entry and keeps an official https source',()=>{
  const ids=new Set(FINANCIAL_TERMS.map(term=>term.id));
  for(const term of FINANCIAL_TERMS){for(const id of term.related??[])expect(ids.has(id),`${term.id} -> ${id}`).toBe(true);expect(term.source.startsWith('https://'),term.id).toBe(true);}
 });
 it('keeps the converted share counts consistent',()=>{
  const [before,after]=numbers('convertible-bond');
  expect(before[0]/before[2]).toBe(after[1]);
  const [own,borrowed,total]=numbers('margin')[1];
  expect(total-borrowed).toBe(own);
 });
});
describe('economic release terms (2026-12-11)',()=>{
 it('explains FOMC and the words around it in the dictionary',()=>{
  const ids=new Set(FINANCIAL_TERMS.map(term=>term.id));
  for(const id of ['fed','fomc','policy-rate','cpi','dot-plot'])expect(ids.has(id),id).toBe(true);
  const fomc=FINANCIAL_TERMS.find(term=>term.id==='fomc')!;
  expect(fomc.aliases).toContain('FOMC');
  expect(fomc.meaning).toMatch(/한국 시간/);
 });
});
describe('every number is shown with its own unit (2026-12-27)',()=>{
 const shown=Object.entries(DICTIONARY_SCENES).filter(([,scene])=>scene.kind!=='flow').flatMap(([id,scene])=>scene.frames.flatMap(frame=>frame.labels.map((label,i)=>({id,name:`${id} · ${label}`,label,value:frame.values[i],unit:sceneUnit(scene,frame,i)}))));
 const names=(items:typeof shown)=>[...new Set(items.map(item=>item.name))];
 it('keeps the unit next to the number, not inside the name',()=>{
  // 'ROE(%)' 옆에 '10억원'이, '자기자본(10억원)' 옆에 '100억원'이 붙어 있었다.
  expect(names(shown.filter(({label})=>/[()]/.test(label)))).toEqual([]);
  for(const [id,scene] of Object.entries(DICTIONARY_SCENES))for(const frame of scene.frames)if(frame.units)expect(frame.units.length,id).toBe(frame.values.length);
 });
 it('uses units people say aloud, and leaves one out only where the number has none',()=>{
  const spoken=new Set(['원','천원','만원','억원','주','만 주','%','배']);
  expect(names(shown.filter(({unit})=>unit&&!spoken.has(unit)))).toEqual([]);
  expect(names(shown.filter(({unit})=>!unit))).toEqual(['leverage · 기초자산','leverage · 하루 2배 목표','inverse · 기초자산','inverse · 하루 −1배 목표','chart-rsi · RSI']);
 });
 it('writes money and share counts as whole numbers, so 9,990원 is not 0.999만원',()=>{
  expect(names(shown.filter(({unit,value})=>unit&&!['%','배'].includes(unit)&&!Number.isInteger(value)))).toEqual([]);
 });
 it('shows a result that follows from the numbers beside it',()=>{
  const near=(id:string,result:(values:number[])=>number|null)=>{for(const {values} of DICTIONARY_SCENES[id].frames){const expected=result(values.map(Number));if(expected===null)expect(values[2],id).toBeNull();else expect(values[2],id).toBeCloseTo(expected,0);}};
  near('roe',([equity,profit])=>profit/equity*100);
  near('concept:PER',([price,profit])=>profit>0?price/profit:null);
  near('concept:이익률',([sales,profit])=>profit/sales*100);
  near('concept:배당수익률',([price,dividend])=>dividend/price*100);
  near('chart-rsi',([up,down])=>100-100/(1+up/down));
  near('chart-macd',([fast,slow])=>fast-slow);
  for(const id of ['eps','buyback'])near(id,([profit,shares])=>profit*1e8/(shares*1e4));
 });
 it('compares bars only between numbers that share a unit',()=>{
  const bars=(id:string,frame:number)=>{const scene=DICTIONARY_SCENES[id];return scene.frames[frame].values.map((_,i)=>sceneBar(scene,scene.frames[frame],i));};
  expect(bars('roe',0)).toEqual([100,10,null]); expect(bars('roe',1)).toEqual([50,10,null]);
  expect(bars('eps',0)).toEqual([null,null,null]);
  expect(bars('market-cap',0)).toEqual([100,10]); expect(bars('market-cap',1)).toEqual([20,100]);
  expect(bars('refixing',0)).toEqual([80]); expect(bars('refixing',1)).toEqual([100]);
  for(const scene of Object.values(DICTIONARY_SCENES))for(const frame of scene.frames)frame.values.forEach((_,i)=>{const bar=sceneBar(scene,frame,i);if(bar!==null){expect(bar).toBeGreaterThanOrEqual(0);expect(bar).toBeLessThanOrEqual(100);}});
 });
 it('draws the pieces the numbers describe',()=>{
  for(const id of ['stock-split','reverse-split'])for(const frame of DICTIONARY_SCENES[id].frames){expect(frame.blocks!.length,id).toBe(frame.values[1]);expect(new Set(frame.blocks)).toEqual(new Set([`${frame.values[0]}만원`]));}
  // 채권을 주식으로 바꾸면 조각마다 '0만원'이라고 적혀 있었다.
  const [bond,shares]=DICTIONARY_SCENES['convertible-bond'].frames;
  expect(bond.blocks).toEqual(['채권 100만원']); expect(shares.blocks!.length*Number.parseInt(shares.blocks![0],10)).toBe(shares.values[1]);
  for(const {blocks,values} of DICTIONARY_SCENES['bonus-issue'].frames){const [count,worth]=blocks![0].match(/\d+/g)!.map(Number);expect(blocks!.length*count).toBe(values[1]);expect(blocks!.length*worth).toBe(values[2]);}
 });
 it('leaves PER empty in a losing year instead of printing a number',()=>{
  const lost=DICTIONARY_SCENES['concept:PER'].frames.findIndex(frame=>frame.values.includes(null));
  const {values,note}=DICTIONARY_SCENES['concept:PER'].frames[lost];
  expect(values).toEqual([10,-1,null]); expect(note).toContain('‘-’');
  expect(sceneBar(DICTIONARY_SCENES['concept:PER'],DICTIONARY_SCENES['concept:PER'].frames[lost],2)).toBeNull();
  expect(Object.entries(DICTIONARY_SCENES).filter(([,scene])=>scene.frames.some(frame=>frame.values.includes(null))).map(([id])=>id)).toEqual(['concept:PER']);
 });
 it('tells who said a number in an article, one speaker at a time',()=>{
  for(const id of ['article-numbers','consensus','preliminary-results'])expect(DICTIONARY_SCENES[id],id).toBe(DICTIONARY_SCENES['article-numbers']);
  const frames=DICTIONARY_SCENES['article-numbers'].frames;
  expect(frames.map(frame=>frame.labels.length)).toEqual([1,2,3,4]);
  // 앞에서 나온 숫자는 뒤 단계에서도 그대로 남는다. 견준 차이도 숫자와 맞는다.
  for(const frame of frames)expect(frame.values).toEqual(frames[3].values.slice(0,frame.values.length));
  const [,expected,first]=numbers('article-numbers')[3];
  expect(frames[2].note).toContain(`${first-expected}억원 많다`);
  // 뜻에 나온 세 말은 사전 안에서 바로 이어 읽는다.
  const term=FINANCIAL_TERMS.find(item=>item.id==='article-numbers')!;
  expect(term.related).toEqual(expect.arrayContaining(['consensus','preliminary-results','concept:가이던스']));
 });
 it('averages the estimates in the consensus example',()=>{
  const {example=''}=FINANCIAL_TERMS.find(item=>item.id==='consensus')!;
  const [a,b,c,average]=[...example.matchAll(/(\d+)억원/g)].map(match=>Number(match[1]));
  expect((a+b+c)/3).toBe(average);
 });
 it('prints ROE as a percentage on the screen',()=>{
  const term=FINANCIAL_TERMS.find(item=>item.id==='roe')!;
  const text=renderToStaticMarkup(createElement(DictionaryScenarioStage,{term})).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  expect(text).toContain('자기자본 1,000 억원'); expect(text).toContain('순이익 100 억원'); expect(text).toContain('ROE 10 %');
  expect(text).not.toMatch(/ROE 10 억원|\(%\)/);
 });
 it('keeps the bars the same width when a later step shows more numbers',()=>{
  // 첫 단계에는 숫자가 하나뿐이지만 칸은 마지막 단계의 넷에 맞춘다. 그래야 100억원이 어느 단계에서나 같은 길이다.
  const markup=(id:string)=>renderToStaticMarkup(createElement(DictionaryScenarioStage,{term:FINANCIAL_TERMS.find(item=>item.id===id)!}));
  expect(markup('article-numbers')).toMatch(/data-count="4"[^>]*style="--count:4"/);
  expect(markup('roe')).toMatch(/data-count="3" data-digits="4"/);
  // 여섯 자리 숫자(100,000원)는 칸을 넓혀야 옆 칸을 침범하지 않는다.
  expect(markup('adjusted-price')).toContain('data-digits="6"');
 });
});

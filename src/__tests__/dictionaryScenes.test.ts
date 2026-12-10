import {describe,it,expect} from 'vitest';
import {FINANCIAL_TERMS} from '@/lib/financialTerms';
import {dictionaryScene,DICTIONARY_SCENES} from '@/lib/dictionaryScenes';
describe('dictionary interactive explanations',()=>{
 it('covers every published term with an interactive explanation',()=>{
 const native=new Set(['stock','return','chart-volume','etf','fund']);
 expect(FINANCIAL_TERMS.filter(term=>!native.has(term.id)&&!dictionaryScene(term)).map(term=>term.id)).toEqual([]);
 for(const term of FINANCIAL_TERMS){const scene=dictionaryScene(term);if(!scene)continue;expect(scene.frames.length).toBeGreaterThan(1);for(const frame of scene.frames){expect(frame.labels.length).toBe(frame.values.length);expect(frame.values.every(Number.isFinite)).toBe(true);expect(frame.note.length).toBeGreaterThan(0);}}
 });
 it('preserves value through split and reverse split',()=>{
 for(const id of ['stock-split','reverse-split'])for(const frame of DICTIONARY_SCENES[id].frames){expect(frame.values[0]*frame.values[1]).toBe(10);expect(frame.values[2]).toBe(10);}
 });
 it('does not present distribution cash as extra total wealth',()=>{
 for(const frame of DICTIONARY_SCENES.distribution.frames)expect(frame.values[0]+frame.values[1]).toBe(frame.values[2]);
 expect(DICTIONARY_SCENES.distribution.frames[1].values[2]).toBe(DICTIONARY_SCENES.distribution.frames[0].values[2]);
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
  const [before,after]=DICTIONARY_SCENES['convertible-bond'].frames;
  expect(before.values[0]/before.values[2]).toBe(after.values[1]);
  expect(DICTIONARY_SCENES.margin.frames[1].values[2]-DICTIONARY_SCENES.margin.frames[1].values[1]).toBe(DICTIONARY_SCENES.margin.frames[1].values[0]);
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


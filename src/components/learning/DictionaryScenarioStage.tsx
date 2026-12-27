'use client';
import { useState, type CSSProperties } from 'react';
import type { FinancialTerm } from '@/lib/financialTerms';
import { dictionaryScene, sceneBar, sceneUnit } from '@/lib/dictionaryScenes';
import styles from './DictionaryScenarioStage.module.css';

export default function DictionaryScenarioStage({term}:{term:FinancialTerm}) {
 const [step,setStep]=useState(0);
 const scene=dictionaryScene(term);
 if(!scene) return null;
 const frame=scene.frames[step];
 // 조각 그림은 단계마다 조각 수가 달라진다. 가장 많은 단계만큼 자리를 두고 늘고 줄어드는 모습을 보인다.
 const slots=Math.max(...scene.frames.map(item=>item.blocks?.length??0));
 // 막대는 길이로 견준다. 줄이 바뀌거나 단계가 바뀌어도 칸 폭이 같아야 같은 금액이 같은 길이로 보인다.
 const count=Math.max(...scene.frames.map(item=>item.labels.length));
 const digits=Math.max(...scene.frames.flatMap(item=>item.values.map(value=>String(Math.abs(value??0)).replace(/\D/g,'').length)));
 const candle=term.id==='chart-candle';
 const [open,close]=[frame.values[0]??0,frame.values[3]??0];
 return <section className={styles.stage} aria-label={`${term.title} 개념 체험`}>
  <header><span>직접 바꿔보는 개념</span><small>{scene.kind==='flow'?'개념 그림':'가상 예시'}</small></header>
  <div className={styles.steps} aria-label="예시 단계">{scene.frames.map((item,i)=><button type="button" key={item.action} aria-pressed={step===i} onClick={()=>setStep(i)}><small>{String(i+1).padStart(2,'0')}</small>{item.action}</button>)}</div>
  <div className={styles.visual}>
   {slots>0 && <div className={styles.shares} aria-hidden="true">{Array.from({length:slots},(_,i)=>{const text=frame.blocks?.[i];return <span key={i} style={{flex:text?1:0,opacity:text?1:0,marginLeft:text&&i?6:0}}>{text}</span>;})}</div>}
   {candle && <svg className={styles.candle} viewBox="0 0 240 130" role="img" aria-label="고가와 저가 사이의 선, 시가와 종가 사이의 몸통"><line x1="120" x2="120" y1="15" y2="115"/><rect x="95" width="50" y={115-(Math.max(open,close)-95)*100/15} height={Math.abs(close-open)*100/15} /></svg>}
   {scene.kind==='flow' ? <ol className={styles.flow}>{frame.labels.map((label,i)=><li key={label} data-active={i<=step}><span>{i+1}</span><strong>{label}</strong>{i<frame.labels.length-1&&<i aria-hidden="true">→</i>}</li>)}</ol>
   : <div className={styles.metrics} data-count={count} data-digits={digits} style={{'--count':count} as CSSProperties}>{frame.labels.map((label,i)=>{
     const value=frame.values[i], unit=sceneUnit(scene,frame,i), bar=slots||candle?null:sceneBar(scene,frame,i);
     return <div key={i} className={styles.metric}><span>{label}</span><strong>{value===null?'-':<>{value.toLocaleString('ko-KR')}{unit&&<small>{unit}</small>}</>}</strong>{bar!==null&&<div className={styles.track}><i data-negative={(value??0)<0} style={{width:`${bar}%`}}/></div>}</div>;
    })}</div>}
  </div>
  <p className={styles.note} aria-live="polite" aria-atomic="true">{frame.note}</p>
  <footer><small>{scene.caveat}</small><button type="button" onClick={()=>setStep((step+1)%scene.frames.length)}>{step===scene.frames.length-1?'처음부터 보기':'다음 변화 보기'} <span aria-hidden="true">→</span></button></footer>
 </section>;
}

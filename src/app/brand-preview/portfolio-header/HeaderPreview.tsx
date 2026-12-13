'use client';
import { useState, type CSSProperties } from 'react';
import Image from 'next/image';
import JoobiAvatar from '@/components/learning/JoobiAvatar';
import dash from '@/components/portfolio/Dashboard.module.css';
import appUI from '@/components/ui/AppUI.module.css';
import styles from './preview.module.css';

/** Development-only comparison of page-title faces on the shipped 내 투자 heading.
 *  ④ is the live title role; ⑤–⑨ use local preview subsets that are not committed. */
type Option = { key: string; label: string; note: string; style?: CSSProperties; className?: string; group?: 'base' };
const ui: CSSProperties = { fontFamily: 'var(--font-ui)' };
const OPTIONS: Option[] = [
  { key: 'before', label: '① 이전', note: 'Pretendard 24px · 650', style: { ...ui, fontSize: 24, fontWeight: 650, letterSpacing: '-.035em', lineHeight: 1.4 } },
  { key: 'tuned', label: '② 다듬기', note: 'Pretendard 26px · 700', style: { ...ui, fontSize: 26, fontWeight: 700, letterSpacing: '-.015em' } },
  { key: 'hand', label: '③ 브랜드 손글씨', note: 'Single Day 30px', className: styles.handTitle },
  { key: 'sunflower', label: '④ 로고 글꼴', note: 'Sunflower 700 · 27px · 형광펜 없음', group: 'base' },
  { key: 'sf-medium', label: '⑩ 중간 굵기', note: 'Sunflower 500 · 27px · 부드럽게', className: styles.sfMedium, group: 'base' },
  { key: 'sf-light', label: '⑪ 가늘고 크게', note: 'Sunflower 300 · 30px · 여유 있게', className: styles.sfLight, group: 'base' },
  { key: 'sf-large', label: '⑫ 크고 힘 있게', note: 'Sunflower 700 · 31px · 자간 -4%', className: styles.sfLarge, group: 'base' },
  { key: 'sf-marker', label: '⑬ 형광펜 밑줄 · 지금 적용', note: 'Sunflower 700 · 27px · 노란 형광펜 밑줄', className: styles.sfMarker, group: 'base' },
  { key: 'sf-ink', label: '⑭ 따뜻한 먹색', note: 'Sunflower 700 · 27px · 캐릭터 눈 색에서 따온 갈색', className: styles.sfInk, group: 'base' },
  { key: 'jua', label: '⑤ 주아', note: '둥글고 귀여운 굵은 글씨(배달의민족 글꼴) · 28px', className: styles.jua },
  { key: 'dohyeon', label: '⑥ 도현', note: '좁고 각진 제목 글씨(배달의민족 글꼴) · 28px', className: styles.dohyeon },
  { key: 'gowun', label: '⑦ 고운돋움', note: '부드럽고 가벼운 글씨 · 27px', className: styles.gowun },
  { key: 'gothic', label: '⑧ Gothic A1 ExtraBold', note: '깔끔한 현대 고딕 · 26px', className: styles.gothic },
  { key: 'hahmlet', label: '⑨ 함렛 Bold', note: '분류는 명조지만 굵게 쓰면 획 끝만 날카로운 고딕처럼 보임 · 27px', className: styles.hahmlet },
];
const OTHER_TITLES = ['주비 리포트', '분석', '내 종목 소식', '설정'];

function Hero({ option }: { option: Option }) {
  return <div className={dash.hero}>
    <div className={dash.toolbar}>
      <h2 className={`${dash.title} ${option.className ?? ''}`} style={{ ...(option.key === 'sf-marker' ? {} : { textDecorationLine: 'none' }), ...option.style }}>내 투자</h2>
      <div className={styles.tools}>
        <span className={styles.slot}><JoobiAvatar size={38} /></span>
        <span className={styles.slot}><Image src="/illustrations/joobi/dictionary-brown-v1.png" alt="" width={40} height={36} /></span>
      </div>
    </div>
    <div className={dash.valuation}>
      <div className={dash.asset}><span className={dash.assetLabel}>내 주식 평가금액</span><strong className={`${dash.assetValue} ${styles.amount}`}>49,365,133원</strong></div>
      <div className={`${appUI.segments} ${dash.currency}`}><button type="button" className={appUI.segment} aria-pressed="true">₩</button><button type="button" className={appUI.segment} aria-pressed="false">$</button></div>
    </div>
  </div>;
}

export default function HeaderPreview() {
  const [dark, setDark] = useState(false);
  return <div className={`${styles.preview} ${dark ? 'dark' : ''}`}>
    <nav className={styles.toolbar}><button type="button" aria-pressed={dark} onClick={() => setDark(!dark)}>어두운 화면</button></nav>
    {[['④ Sunflower 기반 변형', OPTIONS.filter(option => option.group === 'base')], ['이전 후보', OPTIONS.filter(option => !option.group)]].map(([heading, options]) => <div key={heading as string}>
    <h3 className={styles.groupHeading}>{heading as string}</h3>
    {(options as Option[]).map(option => <section key={option.key} className={styles.row} data-testid={option.key}>
      {[1000, 390].map(width => <figure key={width} style={{ width }}>
        <figcaption><strong>{option.label}</strong> · {option.note} · {width}px</figcaption>
        <div className={styles.frame} data-narrow={width < 500}><Hero option={option} />
          <p className={styles.others}>다른 화면 제목 {OTHER_TITLES.map(text => <span key={text} className={`${styles.otherTitle} ${option.className ?? styles.titleFace}`} style={option.style ? { ...option.style, fontSize: 20 } : undefined}>{text}</span>)}</p>
        </div>
      </figure>)}
    </section>)}
    </div>)}
  </div>;
}

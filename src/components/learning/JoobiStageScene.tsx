'use client';

import { useId, type ReactNode } from 'react';
import { getJoobiCharacter, type JoobiCharacter } from '@/config/joobiCharacters';
import { useJoobiCharacter } from '@/hooks/useJoobiCharacter';
import type { JoobiStage } from '@/lib/joobiProgress';
import JoobiSproutRig from './JoobiSproutRig';
import styles from './JoobiStageScene.module.css';

/* Every prop shares the portrait's 1254-unit space. Props sit in front of the lower body so the
   eyes stay visible, and nothing hints at a price direction (the chart ends level, checks are
   about evidence, not about gains). The resting frame of each scene is the meaningful pose, so
   reduced motion still shows what Joobi is doing. */
const line = (d: string) => <path className={styles.line} d={d} />;

const PROPS: Record<JoobiStage, ReactNode> = {
  // 질문을 보낼 준비: a folded paper plane leaves Joobi's side.
  checking: <g className={styles.plane}>
    <path className={styles.paper} d="M-120 -10L120 -75L-40 40Z" />
    <path className={styles.paperShade} d="M-40 40L120 -75L-10 85Z" />
    <path className={styles.fold} d="M-40 40L120 -75" />
  </g>,
  // 종목과 시장 자료 확인: a magnifier sweeps over a small chart card.
  sources: <>
    <rect className={styles.paper} x="400" y="910" width="540" height="290" rx="34" />
    <path className={styles.chart} d="M455 1080L535 1036L615 1098L700 1030L790 1104L885 1068" />
    {line('M455 1160H885')}
    <g className={styles.magnifier}>
      <circle className={styles.lens} r="100" />
      <path className={styles.handle} d="M74 74L160 160" />
    </g>
  </>,
  // 관련 보도 읽기: a newspaper held up, eyes moving along the lines, a page turning.
  articles: <g className={styles.newspaper}>
    <rect className={styles.paper} x="350" y="842" width="600" height="372" rx="18" />
    <path className={styles.fold} d="M650 858V1198" />
    <rect className={styles.headline} x="392" y="884" width="220" height="44" rx="10" />
    {line('M395 975H612M395 1025H612M395 1075H596M395 1125H612M395 1170H556')}
    <rect className={styles.picture} x="690" y="884" width="220" height="118" rx="12" />
    {line('M690 1050H910M690 1100H896M690 1150H858')}
    <g className={styles.turningPage}>
      <rect className={styles.paper} x="650" y="842" width="300" height="372" rx="18" />
      {line('M690 930H900M690 990H900M690 1050H880M690 1110H900')}
    </g>
  </g>,
  // 빠진 배경을 더 찾아보기: flipping through a folder until one more card comes out.
  supplement: <>
    <path className={styles.folderBack} d="M470 940H600L640 980H905Q930 980 930 1005V1190Q930 1215 905 1215H495Q470 1215 470 1190Z" />
    <g className={styles.cardOne}><rect className={styles.paper} x="520" y="925" width="330" height="200" rx="18" />{line('M560 975H760')}</g>
    <g className={styles.cardTwo}><rect className={styles.paper} x="545" y="945" width="330" height="200" rx="18" />{line('M585 995H800')}</g>
    <g className={styles.foundCard}>
      <rect className={styles.paper} x="560" y="960" width="280" height="190" rx="18" />
      {line('M600 1015H790M600 1065H760')}
      <g className={styles.plus}><circle r="58" /><path d="M-26 0H26M0 -26V26" /></g>
    </g>
    <path className={styles.folderFront} d="M455 1030H945L915 1215H485Z" />
  </>,
  // 자료를 연결해 설명을 정리: loose sheets come in, then get tapped into one neat stack (탁, 탁).
  writing: <g className={styles.stack}>
    <path className={styles.impact} d="M380 1210L325 1236M380 1170L318 1172M900 1210L955 1236M900 1170L962 1172" />
    <g className={styles.sheetOne}><rect className={styles.paper} x="420" y="900" width="440" height="300" rx="26" />{line('M470 975H780')}</g>
    <g className={styles.sheetTwo}><rect className={styles.paper} x="420" y="900" width="440" height="300" rx="26" />{line('M470 975H760M470 1040H800')}</g>
    <g className={styles.sheetThree}><rect className={styles.paper} x="420" y="900" width="440" height="300" rx="26" />{line('M470 970H770M470 1035H810M470 1100H700')}</g>
  </g>,
  // 답변과 근거 확인: one check per row on a clipboard, with a small nod each time.
  validating: <>
    <rect className={styles.board} x="440" y="922" width="460" height="340" rx="34" />
    <rect className={styles.paper} x="476" y="966" width="388" height="268" rx="14" />
    <rect className={styles.clip} x="604" y="900" width="132" height="52" rx="22" />
    {[1030, 1100, 1170].map((y, index) => <g key={y}>
      <rect className={styles.box} x="508" y={y - 28} width="56" height="56" rx="12" />
      {line(`M600 ${y}H${index === 1 ? 790 : 830}`)}
      <path className={styles.check} data-row={index} pathLength={1} d={`M518 ${y - 2}L538 ${y + 18}L574 ${y - 30}`} />
    </g>)}
  </>,
};

/** Decorative: the status text next to it carries the stage for assistive technology. */
export default function JoobiStageScene({ stage, size = 60, character: shown }: { stage: JoobiStage; size?: number; character?: JoobiCharacter }) {
  const preferred = useJoobiCharacter();
  const character = shown ?? preferred;
  const id = useId().replace(/:/g, '');
  return <span className={styles.scene} data-stage={stage} data-character={character} style={{ width: size, height: size }} aria-hidden="true">
    <svg key={stage} viewBox="70 110 1170 1170" focusable="false">
      <ellipse className={styles.shadow} cx="640" cy="1110" rx="250" ry="22" />
      <g className={styles.actor}>
        {character === 'sprout'
          ? <JoobiSproutRig id={id} classes={styles} />
          : <image href={getJoobiCharacter(character).svgImage} width="1254" height="1254" />}
      </g>
      <g className={styles.props}>{PROPS[stage]}</g>
    </svg>
  </span>;
}

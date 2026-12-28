'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { comesBack, stampDate } from '@/lib/newYear/copy';
import type { NewYearDay } from '@/lib/newYear/days';
import { icsHref } from '@/lib/newYear/ics';
import { askToKeep, isNewYearSaved, updateNewYearPage, writtenReasons, type NewYearPage } from '@/lib/newYear/store';
import { kstDate } from '@/utils/kstDate';
import { Stamp, StampSpot } from './CakeArt';
import styles from './diary.module.css';
import { drawPicture, pictureText } from './picture';

type Picture = { state: 'drawing' } | { state: 'ready'; url: string; blob: Blob; text: string } | { state: 'failed' };

/** 펼친 그림. 떡이나 글을 고치면 다시 그린다. */
function usePicture(open: boolean, page: NewYearPage, days: readonly NewYearDay[], hideNames: boolean): Picture {
  const [picture, setPicture] = useState<Picture>({ state: 'drawing' });
  useEffect(() => {
    if (!open) return;
    let active = true, url = '';
    const view = { page, days, hideNames };
    void drawPicture(view).catch(() => null).then(blob => {
      if (!active) return;
      if (blob) url = URL.createObjectURL(blob);
      setPicture(blob ? { state: 'ready', url, blob, text: pictureText(view) } : { state: 'failed' });
    });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [open, page, days, hideNames]);
  return picture;
}

/** 마지막 칸. 도장을 찍으면 한 장이 끝나고, 그림·달력·계좌로 남길 수 있다. */
export default function Keepsake({ page, days }: { page: NewYearPage; days: readonly NewYearDay[] }) {
  const [fresh, setFresh] = useState(false), [open, setOpen] = useState(false), [hideNames, setHideNames] = useState(false), [told, setTold] = useState('');
  const [today] = useState(() => kstDate(Date.now()).key), figure = useRef<HTMLElement>(null);
  const picture = usePicture(open, page, days, hideNames), { stamped, marks } = page;
  const hasReason = writtenReasons(page).length > 0;
  const ready = picture.state === 'ready';

  // 휴대폰에서는 그림이 버튼 아래에 생겨 화면 밖일 수 있다. 다 그려지면 보이는 곳까지만 옮긴다.
  useEffect(() => {
    if (open && ready) figure.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [open, ready]);

  const seal = () => { setFresh(true); updateNewYearPage(old => ({ ...old, stamped: kstDate(Date.now()).key })); };
  const save = async () => {
    if (picture.state !== 'ready') return;
    const touch = window.matchMedia('(pointer: coarse)').matches, file = new File([picture.blob], 'joobi-2027.png', { type: 'image/png' });
    if (touch && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (error) { if (error instanceof DOMException && error.name === 'AbortError') return; }
    }
    const link = document.createElement('a');
    link.href = picture.url; link.download = 'joobi-2027.png';
    link.click();
    // 다른 앱 안에서 연 화면은 내려받기를 막아 두기도 한다. 그때도 그림을 길게 누르면 저장된다.
    setTold(touch ? '저장되지 않았으면 그림을 길게 누르거나 화면을 캡처해 주세요.' : '그림을 내려받았어요.');
  };
  const keep = () => { if (hasReason) askToKeep(); else setTold('산 이유를 한 줄이라도 적으면 종목 메모에 넣을 수 있어요.'); };

  return <section className={styles.end} aria-label="도장 찍고 남기기">
    <div className={styles.finish}>
      <p aria-live="polite">
        <strong>{stamped ? '2027년 첫 장을 채웠어요' : '다 했으면 도장을 찍어요'}</strong>
        <span>{stamped ? comesBack(marks, today) : <><span className={styles.line}>빈칸이 있어도 돼요.</span> <span className={styles.line}>찍은 뒤에도 고칠 수 있어요.</span></>}</span>
      </p>
      <div className={styles.seal}>{stamped ? <Stamp day={stamped} fresh={fresh} label={`${stampDate(stamped)}에 찍은 도장`} /> : <StampSpot />}</div>
    </div>
    <div className={styles.acts}>
      <button type="button" className={styles.go} disabled={open && picture.state === 'drawing'} onClick={!stamped ? seal : open ? save : () => { setTold(''); setOpen(true); }}>
        {!stamped ? '도장 찍기' : open ? '그림 저장하기' : '그림으로 남기기'}
      </button>
      {stamped && <>
        <div className={styles.pair}>
          {marks.length
            ? <a href={icsHref(marks)} className={styles.quiet}>달력에 넣기</a>
            : <button type="button" className={styles.quiet} onClick={() => setTold('날짜에 동그라미를 치면 그날을 달력에 넣을 수 있어요.')}>달력에 넣기</button>}
          {/* 홈에서 로그인했는지 보고 이어서 묻는다. 로그인하지 않았으면 로그인 창이 먼저 열린다. */}
          {hasReason
            ? <Link href="/?login=1" prefetch={false} className={styles.quiet} onClick={keep}>계좌에 넣어 두기</Link>
            : <button type="button" className={styles.quiet} onClick={keep}>계좌에 넣어 두기</button>}
        </div>
        {open && <button type="button" role="switch" className={styles.toggle} aria-checked={hideNames} onClick={() => setHideNames(value => !value)}><span>그림에서 종목 이름 가리기</span><i aria-hidden="true" /></button>}
        <p role="status" className={styles.tell}>{told}</p>
        {open && <figure ref={figure} className={styles.picture}>
          {/* 휴대폰에서 길게 눌러 저장할 수 있게 진짜 그림(img)으로 보인다. 브라우저가 그린 것이라 next/image가 할 일이 없다. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture.state === 'ready' && <img src={picture.url} alt={picture.text} width={1080} height={1350} />}
          {picture.state === 'failed' && <figcaption>이 브라우저에서는 그림을 만들지 못했어요. 화면을 캡처해 남길 수 있어요.</figcaption>}
        </figure>}
        {open && <button type="button" className={`${styles.text} ${styles.fold}`} onClick={() => { setOpen(false); setTold(''); }}>그림 접기</button>}
      </>}
      <p className={styles.tell}>{isNewYearSaved()
        ? '적은 글은 지금 쓰는 브라우저에만 남아요. 오래 열지 않으면 지워질 수 있으니 그림이나 계좌로 남겨 두세요.'
        : '이 브라우저는 저장을 막아 두어서 창을 닫으면 적은 글이 사라져요. 그림으로 남겨 두세요.'}</p>
    </div>
  </section>;
}

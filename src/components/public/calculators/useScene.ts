import { useCallback, useEffect, useRef, useState } from 'react';

/** 숫자를 고쳤을 때 그림이 따라가는 시간(ms) */
const FOLLOW_MS = 360;

/** ms 동안 step을 0에서 1까지 부른다. 움직임을 줄여 달라고 한 기기에는 마지막 모습만 준다. 돌려주는 함수를 부르면 멈춘다. */
function animate(ms: number, step: (progress: number) => void): () => void {
  const length = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms, start = performance.now();
  let frame = 0;
  // 가려진 탭처럼 움직임이 멈추는 곳에서도 마지막 모습은 그린다.
  const late = window.setTimeout(() => { cancelAnimationFrame(frame); step(1); }, length + 500);
  const tick = (now: number) => {
    const progress = length ? Math.min(1, Math.max(0, (now - start) / length)) : 1;
    step(progress);
    if (progress < 1) frame = requestAnimationFrame(tick); else window.clearTimeout(late);
  };
  frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); window.clearTimeout(late); };
}

type Numbers<Values> = { [Key in keyof Values]: number };
const between = <Values extends Numbers<Values>>(from: Values, to: Values, amount: number): Values =>
  Object.fromEntries(Object.entries<number>(to).map(([key, value]) => [key, from[key as keyof Values] + (value - from[key as keyof Values]) * amount])) as Values;
const same = <Values extends Numbers<Values>>(left: Values, right: Values) => (Object.keys(right) as (keyof Values)[]).every(key => left[key] === right[key]);

/**
 * 숫자로 그리는 그림의 움직임. 처음 보일 때 이야기를 한 번 보여 주고, 그 뒤로는 고친 숫자를 따라간다.
 * complete는 그림을 그릴 만큼 숫자가 찼는지, setting이 바뀌면(한국·미국 주식) 이야기를 처음부터 다시 보여 준다.
 */
export function useScene<Values extends Numbers<Values>>(values: Values, { setting, complete, storyMs }: { setting: string; complete: (values: Values) => boolean; storyMs: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [scene, setScene] = useState({ shown: values, progress: 0 });
  const latest = useRef({ values, setting }), drawn = useRef(values), stop = useRef<() => void>(() => {});

  const play = useCallback((ms: number, sceneAt: (progress: number) => { shown: Values; progress: number }) => {
    stop.current();
    stop.current = animate(ms, progress => {
      const next = sceneAt(progress);
      drawn.current = next.shown;
      setScene(next);
    });
  }, []);
  const replay = useCallback(() => play(storyMs, progress => ({ shown: latest.current.values, progress })), [play, storyMs]);

  useEffect(() => {
    const from = drawn.current, turned = latest.current.setting !== setting;
    latest.current = { values, setting };
    if (turned) replay();
    else if (!same(from, values)) {
      const follow = complete(from) && complete(values);
      play(follow ? FOLLOW_MS : 0, progress => ({ shown: progress < 1 ? between(from, values, 1 - (1 - progress) ** 3) : values, progress: 1 }));
    }
  }, [values, setting, complete, play, replay]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = new ResizeObserver(([{ contentRect: { width, height } }]) => { if (width && height) setSize({ width, height }); });
    const watch = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio < 0.5) return;
      watch.disconnect();
      replay();
    }, { threshold: [0.5, 0.6] });
    measure.observe(element);
    watch.observe(element);
    return () => { measure.disconnect(); watch.disconnect(); stop.current(); };
  }, [replay]);

  return { box, size, replay, ...scene };
}

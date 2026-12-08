import { useEffect, useState } from 'react';

/**
 * True while the reader is scrolling down a page or a scroll box (2026-12-08 decision: the floating Joobi
 * button covered the ↗ links in the news list and "사업 살펴보기" in stock detail). Scrolling up, or coming
 * within `topZone` of the top, shows it again. Listens in the capture phase so scroll boxes such as the
 * stock detail body count too; horizontal strips do not change scrollTop and are ignored.
 */
/** Next hidden state after a scroll from `previous` to `position`; unchanged for small moves. */
export function nextScrollHidden(hidden: boolean, previous: number, position: number, threshold = 6, topZone = 64) {
  const delta = position - previous;
  if (position < topZone || delta < -threshold) return false;
  if (delta > threshold) return true;
  return hidden;
}

export function useHideOnScrollDown(enabled = true, { threshold = 6, topZone = 64 } = {}) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const last = new WeakMap<object, number>();
    // The page's starting point is known now; a scroll box's is taken from its first event.
    last.set(document, window.scrollY);
    const onScroll = (event: Event) => {
      const target = event.target;
      const box = target instanceof Element ? target : null;
      const key: object = box ?? document;
      const position = box ? box.scrollTop : window.scrollY;
      const previous = last.get(key);
      last.set(key, position);
      if (previous === undefined) return;
      setHidden(hidden => nextScrollHidden(hidden, previous, position, threshold, topZone));
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [enabled, threshold, topZone]);
  return enabled && hidden;
}

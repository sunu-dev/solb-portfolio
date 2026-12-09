import { afterEach, expect, it, vi } from 'vitest';
import { runMenuAction } from '@/lib/menuRegistry';

afterEach(() => vi.unstubAllGlobals());

function stubWindow(sequence: string[], frames: FrameRequestCallback[]) {
  vi.stubGlobal('CustomEvent', class { constructor(public type: string) {} });
  vi.stubGlobal('window', {
    dispatchEvent: (event: { type: string }) => { sequence.push(`dispatch:${event.type}`); return true; },
    matchMedia: () => ({ matches: true }),
  });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
}

it('opens a dialog from the menu only after the menu closes, so Esc returns focus to the menu button', () => {
  const sequence: string[] = [];
  const frames: FrameRequestCallback[] = [];
  stubWindow(sequence, frames);
  runMenuAction({ kind: 'event', event: 'open-economic-calendar' }, {
    setCurrentSection: vi.fn(), setCurrentTab: vi.fn(), onNavigate: () => sequence.push('close-menu'),
  });
  expect(sequence).toEqual(['close-menu']);
  frames.splice(0).forEach(callback => callback(0));
  expect(sequence).toEqual(['close-menu', 'dispatch:open-economic-calendar']);
});

it('opens stock search for 관심 종목 when the holdings tabs are hidden (no stocks yet)', () => {
  const sequence: string[] = [];
  const frames: FrameRequestCallback[] = [];
  stubWindow(sequence, frames);
  vi.stubGlobal('document', { querySelector: () => ({ checkVisibility: () => false, scrollIntoView: vi.fn() }) });
  const setCurrentTab = vi.fn();
  runMenuAction({ kind: 'section', section: 'portfolio', tab: 'watching' }, {
    setCurrentSection: vi.fn(), setCurrentTab, onNavigate: () => sequence.push('close-menu'),
  });
  expect(setCurrentTab).toHaveBeenCalledWith('watching');
  frames.splice(0).forEach(callback => callback(0));
  expect(sequence).toEqual(['close-menu', 'dispatch:open-search']);
});

it('scrolls to the holdings tabs for 관심 종목 when they are shown', () => {
  const sequence: string[] = [];
  const frames: FrameRequestCallback[] = [];
  stubWindow(sequence, frames);
  const tabs = { checkVisibility: () => true, scrollIntoView: vi.fn() };
  vi.stubGlobal('document', { querySelector: () => tabs });
  runMenuAction({ kind: 'section', section: 'portfolio', tab: 'watching' }, {
    setCurrentSection: vi.fn(), setCurrentTab: vi.fn(), onNavigate: () => sequence.push('close-menu'),
  });
  frames.splice(0).forEach(callback => callback(0));
  expect(tabs.scrollIntoView).toHaveBeenCalledWith({ behavior: 'instant', block: 'center' });
  expect(sequence).toEqual(['close-menu']);
});

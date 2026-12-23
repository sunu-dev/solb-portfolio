import { describe, expect, it } from 'vitest';
import { canShowAutomaticPrompt } from '@/lib/automaticPrompt';

function page({ hidden = false, modal = false, editing = false, sidecar = '', tourPending = false } = {}) {
  return {
    visibilityState: hidden ? 'hidden' : 'visible',
    querySelector: (selector: string) => modal || sidecar && selector.includes(`[data-sidecar-state="${sidecar}"]`) ? {} : null,
    activeElement: { closest: () => editing ? {} : null },
    defaultView: { localStorage: { getItem: (key: string) => tourPending && key === 'solb_tour_pending' ? '1' : null } },
  } as unknown as Document;
}

describe('automatic prompts preserve the current task', () => {
  it('allows an automatic notice on an idle visible page', () => {
    expect(canShowAutomaticPrompt(page())).toBe(true);
  });
  it('does not take focus from an open modal', () => {
    expect(canShowAutomaticPrompt(page({ modal: true }))).toBe(false);
  });
  it('gives a live market notice priority and allows prompts with historical notices', () => {
    expect(canShowAutomaticPrompt(page({ sidecar: 'live' }))).toBe(false);
    expect(canShowAutomaticPrompt(page({ sidecar: 'record' }))).toBe(true);
  });
  it('does not interrupt input, including a child inside an editable area', () => {
    expect(canShowAutomaticPrompt(page({ editing: true }))).toBe(false);
  });
  it('does not open a notice in a background tab', () => {
    expect(canShowAutomaticPrompt(page({ hidden: true }))).toBe(false);
  });
  it('waits while the first-time screen tour is about to start', () => {
    expect(canShowAutomaticPrompt(page({ tourPending: true }))).toBe(false);
  });
});

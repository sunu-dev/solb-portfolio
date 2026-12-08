import { useSyncExternalStore } from 'react';
import { usePortfolioStore } from '@/store/portfolioStore';

const query = '(prefers-color-scheme: dark)';
function subscribe(onChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/**
 * Whether the screen is dark. Until someone presses the theme button on this device the phone or
 * computer setting decides; after that their choice is kept (2026-12-08 decision).
 * Before this, the saved value was false by default, so dark only meant the button was pressed:
 * a saved `darkMode: true` without `darkModeChosen` is treated as a choice.
 */
export function effectiveDarkMode(darkMode: boolean, darkModeChosen: boolean | undefined, systemDark: boolean) {
  return (darkModeChosen ?? darkMode) ? darkMode : systemDark;
}

export function useDarkMode() {
  const darkMode = usePortfolioStore(s => s.darkMode);
  const darkModeChosen = usePortfolioStore(s => s.darkModeChosen);
  const setDarkMode = usePortfolioStore(s => s.setDarkMode);
  const systemDark = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
  const dark = effectiveDarkMode(darkMode, darkModeChosen, systemDark);
  return { darkMode: dark, toggleDarkMode: () => setDarkMode(!dark) };
}

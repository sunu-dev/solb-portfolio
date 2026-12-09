'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';

const SettingsPanel = dynamic(() => import('./SettingsPanel'));

/**
 * Settings load on the first 'toggle-settings' (header, menu, account menu) instead of with every page
 * (2026-12-09). After that the panel handles the event itself.
 */
export default function LazySettingsPanel({ isLoggedIn }: { isLoggedIn: boolean }) {
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (requested) return;
    const open = () => setRequested(true);
    window.addEventListener('toggle-settings', open);
    return () => window.removeEventListener('toggle-settings', open);
  }, [requested]);
  return requested ? <SettingsPanel isLoggedIn={isLoggedIn} initiallyOpen /> : null;
}
